/**
 * Totaux par jour lus chaque matin par le tableau de bord de l'éditeur (GET /api/totaux).
 * Des nombres seulement : aucun nom, aucune adresse, aucun compte.
 */
import { sql } from 'drizzle-orm'
import { db, withStatementTimeout } from '@sortir/db'
import { FREQUENCIES, type Frequency } from '@/lib/letter/frequency'
import { BILLET, COMPTE, GESTE } from '@/lib/mesure'

export interface Mesure { jour: string; mesure: string; detail?: string; valeur: number }
export interface LigneCompteur { jour: string; genre: string; cle: string; nombre: number }
export interface LigneActivite { jour: string; mesure: string; valeur: number }
export interface Etat {
  comptes_total: number
  actifs_30j: number
  lettre_abonnes: number
  /** « 12 chaque semaine, 3 une fois par mois » ; absent sans abonné. */
  lettre_rythmes?: string
  sorties_a_venir: number
  derniere_collecte: string | null
  compteur_allume: boolean
  /** « 4 sur 90 (4 %) » : les membres inscrits depuis au moins 7 jours, et ceux qui sont revenus après ces 7 jours. */
  retour_7j?: string
  alerte?: string
}

const ACTIVITES = ['inscriptions', 'membres_actifs', 'membres_revenus', 'sorties_gardees', 'alertes_creees', 'lettre_inscriptions', 'lettre_desinscriptions']
const DETAILS: Record<string, string> = { page: 'pages', provenance: 'provenances', appareil: 'appareils', appli_version: 'appli_versions' }

/** Avant ce jour, des robots déguisés en navigateurs comptaient comme des visiteurs : ces lignes restent en base, sans être données. */
export const SITE_DEPUIS = '2026-12-29'
/** Le premier jour entier où les clics sur « Réserver » sont comptés. */
export const BILLETS_DEPUIS = '2026-12-30'
/** Les gestes comptés (MSR-001), sous les noms donnés au tableau de bord. Un clic n'est ni un achat ni une présence. */
const GESTES: Record<string, string> = {
  recherche_vide: 'recherches_sans_resultat',
  critere_change: 'criteres_changes',
  trois_idees: 'trois_idees_demandees',
  sortie_gardee: 'sorties_mises_de_cote',
  partage_prepare: 'partages_prepares',
  lettre_commencee: 'questionnaires_lettre_commences',
  lettre_terminee: 'questionnaires_lettre_termines',
  pub_juno_clic: 'pubs_juno_clics',
  pub_juno_masquee: 'pubs_juno_masquees',
}
const DECISIONS = 'decisions_pour_100_visiteurs'
const ROBOTS = 'Robots écartés (hors total)'
const CONNEXION = '/login'

export function jours(de: string, a: string): string[] {
  const liste: string[] = []
  for (let t = Date.parse(de); t <= Date.parse(a); t += 86_400_000) liste.push(new Date(t).toISOString().slice(0, 10))
  return liste
}

/**
 * Un jour où le compteur tournait sans rien recevoir vaut 0 ; un jour d'avant sa mise en route est absent.
 * `debut` : le premier jour jamais compté, `null` si rien ne l'a encore été.
 */
export function mesuresDesCompteurs(lignes: LigneCompteur[], debuts: { site: string | null; appli: string | null; gestes?: string | null }, depuis: string, aujourdhui: string): Mesure[] {
  const somme = new Map<string, number>()
  const mesures: Mesure[] = []
  for (const l of lignes) {
    if (!l.genre.startsWith('appli_') && (!debuts.site || l.jour < debuts.site)) continue
    if (l.genre === 'provenance' && l.cle.startsWith(COMPTE)) {
      mesures.push({ jour: l.jour, mesure: 'comptes_depuis', detail: l.cle.slice(COMPTE.length), valeur: l.nombre })
      continue
    }
    if (l.genre === 'provenance' && l.cle.startsWith(BILLET)) {
      if (l.jour < BILLETS_DEPUIS) continue
      mesures.push({ jour: l.jour, mesure: 'billetteries', detail: l.cle.slice(BILLET.length), valeur: l.nombre })
      somme.set(`${l.jour}|billetterie_clics`, (somme.get(`${l.jour}|billetterie_clics`) ?? 0) + l.nombre)
      continue
    }
    if (l.genre === 'provenance' && l.cle.startsWith(GESTE)) {
      // Le premier jour, les gestes n'ont été comptés qu'une partie de la journée.
      if (!debuts.gestes || l.jour <= debuts.gestes) continue
      const [geste, detail] = l.cle.slice(GESTE.length).split(':')
      if (!GESTES[geste]) continue
      mesures.push({ jour: l.jour, mesure: `${GESTES[geste]}_detail`, detail: geste === 'trois_idees' ? `${detail} idée${Number(detail) > 1 ? 's' : ''}` : detail, valeur: l.nombre })
      for (const nom of [GESTES[geste], ...((geste === 'sortie_gardee' || geste === 'partage_prepare') && detail !== 'appli' ? ['decisions'] : [])])
        somme.set(`${l.jour}|${nom}`, (somme.get(`${l.jour}|${nom}`) ?? 0) + l.nombre)
      continue
    }
    const detail = l.genre === 'appareil' && l.cle === 'robot' ? ROBOTS : l.cle
    if (DETAILS[l.genre]) mesures.push({ jour: l.jour, mesure: DETAILS[l.genre], detail, valeur: l.nombre })
    const total = l.genre === 'page' ? 'pages_vues' : DETAILS[l.genre] ? null : l.genre
    if (l.genre === 'page' && l.cle === CONNEXION) somme.set(`${l.jour}|connexions_ouvertes`, l.nombre)
    if (total) somme.set(`${l.jour}|${total}`, (somme.get(`${l.jour}|${total}`) ?? 0) + l.nombre)
  }
  const ajouter = (debut: string | null, noms: string[]) => {
    if (!debut) return
    for (const jour of jours(debut > depuis ? debut : depuis, aujourdhui))
      for (const mesure of noms) mesures.push({ jour, mesure, valeur: somme.get(`${jour}|${mesure}`) ?? 0 })
  }
  ajouter(debuts.site, ['visiteurs', 'pages_vues', 'connexions_ouvertes'])
  ajouter(debuts.site && (debuts.site > BILLETS_DEPUIS ? debuts.site : BILLETS_DEPUIS), ['billetterie_clics'])
  ajouter(debuts.appli, ['appli_utilisateurs', 'appli_ouvertures'])
  if (debuts.gestes) {
    const premier = new Date(Date.parse(debuts.gestes) + 86_400_000).toISOString().slice(0, 10)
    ajouter(premier, Object.values(GESTES))
    // Sur le site seulement : gardées, partages préparés et billetteries ouvertes, pour 100 visiteurs du même jour.
    for (const jour of jours(premier > depuis ? premier : depuis, aujourdhui)) {
      const visiteurs = somme.get(`${jour}|visiteurs`)
      if (!visiteurs) continue
      const decisions = (somme.get(`${jour}|decisions`) ?? 0) + (somme.get(`${jour}|billetterie_clics`) ?? 0)
      mesures.push({ jour, mesure: DECISIONS, valeur: Math.round((decisions / visiteurs) * 100) })
    }
  }
  return mesures
}

export function mesuresDActivite(lignes: LigneActivite[], debut: string, depuis: string, aujourdhui: string): Mesure[] {
  const recues = new Map(lignes.map((l) => [`${l.jour}|${l.mesure}`, l.valeur]))
  return jours(debut > depuis ? debut : depuis, aujourdhui).flatMap((jour) =>
    ACTIVITES.map((mesure) => ({ jour, mesure, valeur: recues.get(`${jour}|${mesure}`) ?? 0 }))
  )
}

/** « 4 sur 90 (4 %) », ou rien tant qu'aucun membre n'a 7 jours. */
export const retour = (revenus: number, anciens: number): string | undefined =>
  anciens > 0 ? `${revenus} sur ${anciens} (${Math.round((revenus / anciens) * 100)} %)` : undefined

/** « 12 chaque semaine, 3 une fois par mois » */
export const parRythme = (n: Partial<Record<Frequency, number>>): string | undefined =>
  FREQUENCIES.filter((f) => n[f.value]).map((f) => `${n[f.value]} ${f.every}`).join(', ') || undefined

/** Ce qui mérite d'être signalé, en clair ; rien quand tout va bien. */
export function alerte(e: Omit<Etat, 'alerte'>, vuesHier: number | null, maintenant: number): string | undefined {
  const dits: string[] = []
  if (!e.derniere_collecte) dits.push('Aucune collecte de sorties réussie.')
  else if (maintenant - Date.parse(e.derniere_collecte) > 36 * 3_600_000) dits.push('Aucune collecte de sorties réussie depuis plus de 36 heures.')
  if (!e.compteur_allume) dits.push('Le compteur de visites est éteint.')
  else if (vuesHier === 0) dits.push('Aucune visite comptée hier.')
  return dits.join(' ') || undefined
}

export async function lireTotaux(depuis: string, maintenant = new Date()): Promise<{ version: 1; mesures: Mesure[]; etat: Etat }> {
  // Une lecture suffit à oublier les empreintes de la veille, même un jour sans visite.
  await db.execute(sql`select mesure_purger()`)
  return withStatementTimeout(20_000, async (tx) => {
    const [repere] = (await tx.execute(sql`
      select to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD') as aujourdhui,
        (select to_char(min(jour), 'YYYY-MM-DD') from mesure_compteurs where genre = 'page' and jour >= ${SITE_DEPUIS}::date) as site,
        (select to_char(min(jour), 'YYYY-MM-DD') from mesure_compteurs where genre = 'appli_ouvertures') as appli,
        (select to_char(min(jour), 'YYYY-MM-DD') from mesure_compteurs where genre = 'provenance' and cle like ${GESTE + '%'}) as gestes,
        (select to_char(min(created_at) at time zone 'Europe/Paris', 'YYYY-MM-DD') from users) as comptes`)) as unknown as Array<{
      aujourdhui: string; site: string | null; appli: string | null; gestes: string | null; comptes: string | null
    }>
    // 40 pages par jour et la page de connexion, le reste regroupé : le total des pages vues reste exact.
    const compteurs = (await tx.execute(sql`
      with rangs as (
        select jour, genre, cle, nombre, row_number() over (partition by jour, genre order by nombre desc, cle) as rang
        from mesure_compteurs where jour >= ${depuis}::date)
      select to_char(jour, 'YYYY-MM-DD') as jour, genre, case when genre = 'page' and rang > 40 and cle <> ${CONNEXION} then 'autres_pages' else cle end as cle,
        sum(nombre)::int as nombre
      from rangs group by 1, 2, 3`)) as unknown as LigneCompteur[]
    const activite = (await tx.execute(sql`
      with borne as (select ${depuis}::date::timestamp at time zone 'Europe/Paris' as de),
      faits as (
        select 'inscriptions' as mesure, created_at as quand, id as qui from users, borne where created_at >= de
        union all select 'sorties_gardees', created_at, user_id from user_saves, borne where created_at >= de
        union all select 'alertes_creees', created_at, user_id from user_follows, borne where created_at >= de
        union all select 'consultations', viewed_at, user_id from user_views, borne where viewed_at >= de
        union all select 'lettre_inscriptions', confirmed_at, id from newsletter_subscribers, borne where confirmed and confirmed_at >= de
        union all select 'lettre_desinscriptions', stopped_at, id from newsletter_subscribers, borne where unsubscribed and confirmed_at is not null and stopped_at >= de),
      dates as (select mesure, qui, to_char(quand at time zone 'Europe/Paris', 'YYYY-MM-DD') as jour from faits)
      select jour, mesure, count(*)::int as valeur from dates where mesure <> 'consultations' group by 1, 2
      union all select jour, 'membres_actifs', count(distinct qui)::int from dates where mesure not in ('lettre_inscriptions', 'lettre_desinscriptions') group by 1
      union all select to_char(f.quand at time zone 'Europe/Paris', 'YYYY-MM-DD'), 'membres_revenus', count(distinct f.qui)::int
        from faits f join users u on u.id = f.qui
        where f.mesure in ('sorties_gardees', 'alertes_creees', 'consultations') and f.quand >= u.created_at + interval '7 days' group by 1`)) as unknown as LigneActivite[]
    const [{ anciens, revenus, rythmes, ...compte }] = (await tx.execute(sql`
      select (select count(*)::int from users) as comptes_total,
        (select count(distinct qui)::int from (
          select user_id as qui from user_saves where created_at >= now() - interval '30 days'
          union all select user_id from user_follows where created_at >= now() - interval '30 days'
          union all select user_id from user_views where viewed_at >= now() - interval '30 days'
          union all select id from users where created_at >= now() - interval '30 days') a) as actifs_30j,
        (select count(*)::int from users where created_at < now() - interval '7 days') as anciens,
        (select count(*)::int from users u where
          exists (select 1 from user_views a where a.user_id = u.id and a.viewed_at >= u.created_at + interval '7 days')
          or exists (select 1 from user_saves a where a.user_id = u.id and a.created_at >= u.created_at + interval '7 days')
          or exists (select 1 from user_follows a where a.user_id = u.id and a.created_at >= u.created_at + interval '7 days')) as revenus,
        (select count(*)::int from newsletter_subscribers where confirmed and not unsubscribed) as lettre_abonnes,
        (select coalesce(jsonb_object_agg(frequency, n), '{}') from (
          select frequency, count(*)::int as n from newsletter_subscribers where confirmed and not unsubscribed group by 1) f) as rythmes,
        (select count(*)::int from events where status = 'active' and start_date >= now()) as sorties_a_venir,
        (select to_char(max(finished_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from ingestion_logs where status in ('success', 'partial')) as derniere_collecte,
        coalesce((select enabled from app_flags where key = 'mesure_visites'), false) as compteur_allume`)) as unknown as Array<Omit<Etat, 'alerte' | 'retour_7j' | 'lettre_rythmes'> & { anciens: number; revenus: number; rythmes: Partial<Record<Frequency, number>> }>
    const e = { ...compte, retour_7j: retour(revenus, anciens), lettre_rythmes: parRythme(rythmes) }
    const { aujourdhui, site, appli, gestes, comptes } = repere
    const mesures = [
      ...mesuresDesCompteurs(compteurs, { site, appli, gestes }, depuis, aujourdhui),
      ...(comptes ? mesuresDActivite(activite, comptes, depuis, aujourdhui) : []),
    ]
    const hier = new Date(Date.parse(aujourdhui) - 86_400_000).toISOString().slice(0, 10)
    const vuesHier = mesures.find((m) => m.jour === hier && m.mesure === 'pages_vues')?.valeur ?? null
    const dit = alerte(e, vuesHier, maintenant.getTime())
    return { version: 1 as const, mesures, etat: dit ? { ...e, alerte: dit } : e }
  })
}
