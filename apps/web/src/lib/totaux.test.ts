import { describe, expect, it, vi } from 'vitest'

vi.mock('@sortir/db', () => ({ db: {}, withStatementTimeout: vi.fn() }))
import { alerte, jours, mesuresDActivite, mesuresDesCompteurs, retour, parRythme } from './totaux'

const valeur = (m: Array<{ jour: string; mesure: string; detail?: string; valeur: number }>, jour: string, mesure: string, detail?: string) =>
  m.find((x) => x.jour === jour && x.mesure === mesure && x.detail === detail)?.valeur

describe('totaux par jour', () => {
  it('passe les mois et le changement d’heure sans sauter ni doubler un jour', () => {
    expect(jours('2026-10-24', '2026-10-26')).toEqual(['2026-10-24', '2026-10-25', '2026-10-26'])
    expect(jours('2026-12-31', '2027-01-01')).toEqual(['2026-12-31', '2027-01-01'])
  })
  it('un jour sans visite vaut 0, un jour d’avant le compteur est absent', () => {
    const m = mesuresDesCompteurs(
      [
        { jour: '2026-12-28', genre: 'page', cle: '/', nombre: 3 },
        { jour: '2026-12-28', genre: 'page', cle: 'autres_pages', nombre: 2 },
        { jour: '2026-12-28', genre: 'visiteurs', cle: '', nombre: 2 },
        { jour: '2026-12-28', genre: 'provenance', cle: 'google', nombre: 5 },
      ],
      { site: '2026-12-28', appli: null }, '2026-12-20', '2026-12-29'
    )
    expect(valeur(m, '2026-12-28', 'pages_vues')).toBe(5)
    expect(valeur(m, '2026-12-28', 'visiteurs')).toBe(2)
    expect(valeur(m, '2026-12-28', 'pages', '/')).toBe(3)
    expect(valeur(m, '2026-12-28', 'provenances', 'google')).toBe(5)
    expect(valeur(m, '2026-12-29', 'visiteurs')).toBe(0)
    expect(valeur(m, '2026-12-27', 'visiteurs')).toBeUndefined()
    // L'appli n'a encore rien envoyé : elle est absente, pas à zéro.
    expect(m.some((x) => x.mesure.startsWith('appli_'))).toBe(false)
  })
  it('laisse de côté les jours faussés par les robots, et montre ceux qui sont écartés', () => {
    const lignes = [
      { jour: '2026-12-28', genre: 'page', cle: '/', nombre: 186 },
      { jour: '2026-12-28', genre: 'visiteurs', cle: '', nombre: 157 },
      { jour: '2026-12-28', genre: 'appli_ouvertures', cle: '', nombre: 1 },
      { jour: '2026-12-29', genre: 'page', cle: '/', nombre: 4 },
      { jour: '2026-12-29', genre: 'appareil', cle: 'mobile', nombre: 4 },
      { jour: '2026-12-29', genre: 'appareil', cle: 'robot', nombre: 9 },
    ]
    const m = mesuresDesCompteurs(lignes, { site: '2026-12-29', appli: '2026-12-28' }, '2026-12-21', '2026-12-29')
    expect(m.filter((x) => x.jour === '2026-12-28').map((x) => x.mesure).sort()).toEqual(['appli_ouvertures', 'appli_utilisateurs'])
    expect(valeur(m, '2026-12-29', 'pages_vues')).toBe(4)
    expect(valeur(m, '2026-12-29', 'appareils', 'mobile')).toBe(4)
    expect(valeur(m, '2026-12-29', 'appareils', 'Robots écartés (hors total)')).toBe(9)
    // Avant la première visite triée, le site ne donne rien plutôt qu'un faux nombre.
    expect(mesuresDesCompteurs(lignes.slice(0, 3), { site: null, appli: null }, '2026-12-21', '2026-12-28')).toEqual([])
  })
  it('donne les ouvertures de la connexion et les pages d’où partent les inscriptions', () => {
    const m = mesuresDesCompteurs(
      [
        { jour: '2026-12-29', genre: 'page', cle: '/', nombre: 8 },
        { jour: '2026-12-29', genre: 'page', cle: '/login', nombre: 3 },
        { jour: '2026-12-29', genre: 'provenance', cle: 'compte:/films/naza', nombre: 2 },
        { jour: '2026-12-29', genre: 'provenance', cle: 'google', nombre: 5 },
      ],
      { site: '2026-12-29', appli: null }, '2026-12-29', '2026-12-30'
    )
    expect(valeur(m, '2026-12-29', 'connexions_ouvertes')).toBe(3)
    expect(valeur(m, '2026-12-29', 'pages_vues')).toBe(11)
    expect(valeur(m, '2026-12-29', 'comptes_depuis', '/films/naza')).toBe(2)
    // Une inscription n'est pas une visite : les provenances n'en gardent pas trace.
    expect(m.filter((x) => x.mesure === 'provenances').map((x) => x.detail)).toEqual(['google'])
    expect(valeur(m, '2026-12-30', 'connexions_ouvertes')).toBe(0)
  })
  it('compte les clics vers les billetteries à partir du premier jour entier', () => {
    const clic = (jour: string, nom: string, nombre: number) => ({ jour, genre: 'provenance', cle: `billet:${nom}`, nombre })
    const m = mesuresDesCompteurs(
      [clic('2026-12-29', 'offi.fr', 9), clic('2026-12-30', 'billetreduc.com', 4), clic('2026-12-30', 'allocine.fr', 2)],
      { site: '2026-12-29', appli: null }, '2026-12-28', '2026-12-31'
    )
    // Le 29, les clics n'ont été comptés qu'une partie de la journée : ce jour n'est pas donné.
    expect(m.some((x) => x.jour === '2026-12-29' && /billet/.test(x.mesure))).toBe(false)
    expect(valeur(m, '2026-12-30', 'billetterie_clics')).toBe(6)
    expect(valeur(m, '2026-12-30', 'billetteries', 'billetreduc.com')).toBe(4)
    expect(valeur(m, '2026-12-31', 'billetterie_clics')).toBe(0)
    expect(m.some((x) => x.mesure === 'provenances')).toBe(false)
  })
  it('compte les gestes à partir du premier jour entier, et les décisions pour 100 visiteurs du site', () => {
    const l = (jour: string, genre: string, cle: string, nombre: number) => ({ jour, genre, cle, nombre })
    const m = mesuresDesCompteurs(
      [
        l('2026-12-30', 'provenance', 'geste:sortie_gardee:site', 50),
        l('2026-12-31', 'visiteurs', '', 40),
        l('2026-12-31', 'provenance', 'geste:recherche_vide:agenda', 5),
        l('2026-12-31', 'provenance', 'geste:critere_change:prix', 1),
        l('2026-12-31', 'provenance', 'geste:trois_idees:0', 2),
        l('2026-12-31', 'provenance', 'geste:trois_idees:3', 4),
        l('2026-12-31', 'provenance', 'geste:sortie_gardee:site', 3),
        l('2026-12-31', 'provenance', 'geste:sortie_gardee:appli', 9),
        l('2026-12-31', 'provenance', 'geste:partage_prepare:amis', 1),
        l('2026-12-31', 'provenance', 'billet:offi.fr', 4),
        l('2026-12-31', 'provenance', 'google', 7),
      ],
      { site: '2026-12-29', appli: null, gestes: '2026-12-30' }, '2026-12-28', '2027-01-01'
    )
    expect(m.some((x) => x.jour === '2026-12-30' && /cote|decisions/.test(x.mesure))).toBe(false)
    expect(valeur(m, '2026-12-31', 'recherches_sans_resultat')).toBe(5)
    expect(valeur(m, '2026-12-31', 'criteres_changes_detail', 'prix')).toBe(1)
    expect(valeur(m, '2026-12-31', 'trois_idees_demandees')).toBe(6)
    expect(valeur(m, '2026-12-31', 'trois_idees_demandees_detail', '0 idée')).toBe(2)
    expect(valeur(m, '2026-12-31', 'sorties_mises_de_cote')).toBe(12)
    // 3 gardées, 1 partage et 4 billetteries pour 40 visiteurs ; l'appli ne se mêle pas aux visiteurs du site.
    expect(valeur(m, '2026-12-31', 'decisions_pour_100_visiteurs')).toBe(20)
    expect(m.filter((x) => x.mesure === 'provenances').map((x) => x.detail)).toEqual(['google'])
    expect(valeur(m, '2027-01-01', 'partages_prepares')).toBe(0)
    expect(valeur(m, '2027-01-01', 'decisions_pour_100_visiteurs')).toBeUndefined()
  })
  it('compte les questionnaires de la lettre, commencés et terminés, et les abonnés par rythme', () => {
    const l = (cle: string, nombre: number) => ({ jour: '2026-12-31', genre: 'provenance', cle, nombre })
    const m = mesuresDesCompteurs([l('geste:lettre_commencee:site', 9), l('geste:lettre_terminee:site', 4)], { site: '2026-12-29', appli: null, gestes: '2026-12-30' }, '2026-12-31', '2026-12-31')
    expect(valeur(m, '2026-12-31', 'questionnaires_lettre_commences')).toBe(9)
    expect(valeur(m, '2026-12-31', 'questionnaires_lettre_termines')).toBe(4)
    expect(parRythme({ monthly: 3, weekly: 12 })).toBe('12 chaque semaine, 3 une fois par mois')
    expect(parRythme({})).toBeUndefined()
  })
  it('compte les pubs pour Juno ouvertes et masquées, par pub et par emplacement', () => {
    const l = (cle: string, nombre: number) => ({ jour: '2026-12-31', genre: 'provenance', cle, nombre })
    const m = mesuresDesCompteurs([l('geste:pub_juno_clic:mariage_accueil', 3), l('geste:pub_juno_clic:studio_fiche', 2), l('geste:pub_juno_masquee:fete_liste', 1)], { site: '2026-12-29', appli: null, gestes: '2026-12-30' }, '2026-12-31', '2027-01-01')
    expect(valeur(m, '2026-12-31', 'pubs_juno_clics')).toBe(5)
    expect(valeur(m, '2026-12-31', 'pubs_juno_masquees')).toBe(1)
    expect(m.filter((x) => x.mesure === 'pubs_juno_clics_detail').map((x) => [x.detail, x.valeur])).toEqual([['mariage_accueil', 3], ['studio_fiche', 2]])
    expect(valeur(m, '2027-01-01', 'pubs_juno_clics')).toBe(0)
    expect(m.filter((x) => x.mesure === 'provenances')).toEqual([])
  })
  it('dit le retour des membres en clair, et se tait sans membre assez ancien', () => {
    expect(retour(4, 90)).toBe('4 sur 90 (4 %)')
    expect(retour(0, 0)).toBeUndefined()
  })
  it('l’activité commence au premier compte, jamais avant la date demandée', () => {
    const m = mesuresDActivite([{ jour: '2026-12-28', mesure: 'inscriptions', valeur: 4 }], '2026-10-01', '2026-12-27', '2026-12-28')
    expect(valeur(m, '2026-12-28', 'inscriptions')).toBe(4)
    expect(valeur(m, '2026-12-27', 'inscriptions')).toBe(0)
    expect(m).toHaveLength(14)
  })
  it('signale une collecte arrêtée et un compteur muet, et se tait quand tout va bien', () => {
    const t = Date.parse('2026-12-28T06:00:00Z')
    const e = { comptes_total: 1, actifs_30j: 1, lettre_abonnes: 0, sorties_a_venir: 1, derniere_collecte: '2026-12-28T04:00:00Z', compteur_allume: true }
    expect(alerte(e, 12, t)).toBeUndefined()
    expect(alerte(e, null, t)).toBeUndefined()
    expect(alerte(e, 0, t)).toContain('Aucune visite comptée hier')
    expect(alerte({ ...e, derniere_collecte: '2026-12-26T04:00:00Z' }, 12, t)).toContain('36 heures')
    expect(alerte({ ...e, compteur_allume: false }, 0, t)).toBe('Le compteur de visites est éteint.')
  })
})
