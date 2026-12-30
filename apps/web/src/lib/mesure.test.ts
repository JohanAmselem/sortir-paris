import { describe, expect, it } from 'vitest'
import { ROBOT_UA, appareil, billetterie, empreinte, gesteMesure, pageInscription, pageMesuree, provenance, robotDeguise, sortieReservee, versionAppli } from './mesure'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1'

describe('pageMesuree', () => {
  it('garde les pages connues et les fiches, sans paramètres', () => {
    expect(pageMesuree('/')).toBe('/')
    expect(pageMesuree('/agenda/?q=jazz&max=20')).toBe('/agenda')
    expect(pageMesuree('/agenda/janvier-2027/concerts')).toBe('/agenda/janvier-2027/concerts')
    expect(pageMesuree('/evenements/nuit-des-musees-2027')).toBe('/evenements/nuit-des-musees-2027')
  })
  it('ne garde jamais le jeton d’un lien personnel, ni une adresse inventée', () => {
    expect(pageMesuree('/on-y-va/AbC123xyz456')).toBe('/on-y-va')
    expect(pageMesuree('/on-y-va/nouveau')).toBe('/on-y-va/nouveau')
    expect(pageMesuree('/newsletter/gerer?token=secret')).toBe('/newsletter/gerer')
    expect(pageMesuree('/marie@exemple.fr')).toBe('autres_pages')
    expect(pageMesuree('/evenements/Marie Dupont')).toBe('autres_pages')
  })
  it('ne compte ni l’admin ni ce qui n’est pas une adresse', () => {
    expect(pageMesuree('/admin/instagram')).toBeNull()
    expect(pageMesuree('https://ailleurs.test/')).toBeNull()
    expect(pageMesuree(undefined)).toBeNull()
  })
})

describe('pageInscription', () => {
  it('retient la page de retour, sinon la page précédente, sans jeton ni paramètre', () => {
    expect(pageInscription('/films/naza?x=1', '/agenda')).toBe('/films/naza')
    expect(pageInscription('/', '/carte')).toBe('/carte')
    expect(pageInscription('/on-y-va/AbC123xyz456', null)).toBe('/on-y-va')
    expect(pageInscription('/', null)).toBe('origine_inconnue')
    expect(pageInscription('/', 'https://ailleurs.test/')).toBe('origine_inconnue')
  })
})

describe('réservation', () => {
  it('n’accepte qu’un numéro de sortie, et ne garde que le nom de la billetterie', () => {
    expect(sortieReservee('0B7C1D2E-1111-4222-8333-444455556666')).toBe('0b7c1d2e-1111-4222-8333-444455556666')
    for (const faux of ['billetreduc.com', "0b7c1d2e'; drop", '', null, 12]) expect(sortieReservee(faux)).toBeNull()
    expect(billetterie('https://www.billetreduc.com/123/evt.htm?ref=x')).toBe('billetreduc.com')
    expect(billetterie('https://billetterie.forumdesimages.fr/')).toBe('billetterie.forumdesimages.fr')
    for (const faux of ['javascript:alert(1)', 'https://', '', null]) expect(billetterie(faux)).toBeNull()
  })
})

describe('provenance', () => {
  const p = (hote: unknown, campagne?: unknown) => provenance(hote, campagne, 'www.panameclub.fr')
  it('range chaque site dans une liste fermée', () => {
    expect(p(null)).toBe('direct')
    expect(p('panameclub.fr')).toBe('interne')
    expect(p('www.google.fr')).toBe('google')
    expect(p('mail.google.com')).toBe('email')
    expect(p('gemini.google.com')).toBe('ia')
    expect(p('l.instagram.com')).toBe('instagram')
    expect(p('com.google.android.googlequicksearchbox')).toBe('google')
    expect(p('fakegoogle.com.attaque.test')).toBe('autre_site')
  })
  it('une campagne marquée passe avant le site d’origine', () => {
    expect(p('www.google.fr', 'newsletter')).toBe('email')
    expect(p(null, 'Instagram')).toBe('instagram')
    expect(p(null, 'nimporte quoi')).toBe('campagne')
  })
})

describe('appareil, appli, empreinte', () => {
  it('reconnaît téléphone, tablette et ordinateur', () => {
    expect(appareil(IPHONE)).toBe('mobile')
    expect(appareil('Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36')).toBe('mobile')
    expect(appareil('Mozilla/5.0 (Linux; Android 16; SM-X910) AppleWebKit/537.36 Chrome/143.0 Safari/537.36')).toBe('tablette')
    expect(appareil('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0 Safari/537.36')).toBe('ordinateur')
    expect(ROBOT_UA.test(IPHONE)).toBe(false)
  })
  it('écarte les robots déguisés, pas les vrais navigateurs', () => {
    const chrome = (systeme: string) => `Mozilla/5.0 (${systeme}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36`
    expect(robotDeguise(chrome('X11; Linux x86_64'))).toBe(true)
    expect(robotDeguise('Mozilla/5.0 (compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)')).toBe(true)
    expect(robotDeguise('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0')).toBe(true)
    for (const vrai of [
      IPHONE,
      chrome('Macintosh; Intel Mac OS X 10_15_7'),
      chrome('Windows NT 10.0; Win64; x64'),
      chrome('Linux; Android 10; K'),
      chrome('X11; CrOS x86_64 14541.0.0'),
      'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0',
    ]) expect(robotDeguise(vrai), vrai).toBe(false)
  })
  it('n’accepte qu’un système et une version bien formés', () => {
    expect(versionAppli('ios', '2.0.0')).toBe('ios 2.0.0')
    expect(versionAppli('windows', '2.0.0')).toBeNull()
    expect(versionAppli('android', '2.0.0; drop')).toBeNull()
  })
  it('ne compte que les gestes de la liste, jamais un texte venu du navigateur', () => {
    expect(gesteMesure('critere_change', 'prix')).toBe('geste:critere_change:prix')
    expect(gesteMesure('trois_idees', '3')).toBe('geste:trois_idees:3')
    expect(gesteMesure('recherche_vide', 'humour à Bastille')).toBeNull()
    expect(gesteMesure('trois_idees', '4')).toBeNull()
    expect(gesteMesure('lettre_commencee', 'site')).toBe('geste:lettre_commencee:site')
    expect(gesteMesure('lettre_terminee', 'toi@exemple.test')).toBeNull()
    expect(gesteMesure('pub_juno_clic', 'mariage_accueil')).toBe('geste:pub_juno_clic:mariage_accueil')
    expect(gesteMesure('pub_juno_masquee', 'studio_liste')).toBe('geste:pub_juno_masquee:studio_liste')
    expect(gesteMesure('pub_juno_clic', 'fete_haut')).toBe('geste:pub_juno_clic:fete_haut')
    expect(gesteMesure('pub_juno_clic', '/evenements/une-sortie')).toBeNull()
    expect(gesteMesure('sortie_gardee', undefined)).toBeNull()
    expect(gesteMesure('constructor', 'name')).toBeNull()
  })
  it('ne laisse sortir ni l’adresse ni le navigateur', () => {
    expect(empreinte('1.2.3.4', IPHONE)).toMatch(/^[0-9a-f]{64}$/)
    expect(empreinte('1.2.3.4', IPHONE)).not.toBe(empreinte('1.2.3.5', IPHONE))
  })
})
