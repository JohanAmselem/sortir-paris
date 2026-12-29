import type { Metadata } from 'next'
import Link from 'next/link'

export const dynamic = 'force-static'

export const metadata: Metadata = {
  title: 'Politique de confidentialité',
  description:
    'Quelles données Paname Club collecte, pourquoi, combien de temps elles sont gardées, avec qui elles sont partagées et comment exercer tes droits.',
  alternates: { canonical: '/confidentialite' },
}

const LAST_UPDATE = '30 décembre 2026'

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} className="font-semibold text-accent underline underline-offset-2" rel="noopener noreferrer">
    {children}
  </a>
)

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="t-title2 text-ink">
        {title}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  )
}

const DATA = [
  { what: 'Erreur signalée sur une fiche', detail: 'La sortie, ce qui est faux (complet, date, lieu ou prix) et l’empreinte d’un numéro tiré au hasard dans ton navigateur, pour qu’un même appareil ne compte qu’une fois. Ni nom ni texte. Effacés au bout de 30 jours.' },
  { what: 'Compte', detail: 'Ton adresse e-mail, et ton nom et ta photo de profil si tu te connectes avec Google.' },
  {
    what: 'Préférences et suivis',
    detail: 'Les catégories, styles de musique, quartiers et budget que tu choisis, les artistes et les lieux que tu suis, tes réglages d’alertes.',
  },
  { what: 'Activité sur le site', detail: 'Tes sorties gardées, tes « J’y vais », tes avis, tes réponses aux jeux du Club (swipes, quiz).' },
  {
    what: 'Notifications sur l’appareil',
    detail: 'Si tu les actives : l’abonnement technique fourni par ton navigateur (adresse d’envoi et clés de chiffrement) ou, dans l’appli, le jeton de notification de ton téléphone et son système (iOS ou Android), sans autre information sur l’appareil.',
  },
  {
    what: 'La lettre Paname',
    detail:
      'Si tu t’inscris : ton adresse e-mail, tes goûts, les lieux et les artistes que tu choisis, le rythme de la lettre, la date et le texte de ton accord, et les sorties déjà envoyées (pour ne pas te les répéter). On ne sait pas si tu ouvres la lettre ni sur quoi tu cliques.',
  },
  {
    what: 'Invitations « On y va ? »',
    detail:
      'La sortie, ton prénom si tu as un compte, et le prénom et la réponse de tes amis. Toute personne qui a le lien peut les voir. Sans compte, on garde aussi l’empreinte d’un numéro tiré au hasard dans ton navigateur, seulement pour limiter le nombre de liens par jour.',
  },
  { what: 'Recherches suivies', detail: 'Les mots et les filtres des recherches pour lesquelles tu demandes une alerte.' },
  { what: '« Tu y es allé ? »', detail: 'Ta réponse pour une sortie passée, si tu la donnes. Personne d’autre ne la voit.' },
  { what: 'Lien d’agenda', detail: 'Si tu relies ton agenda : une adresse personnelle qui donne tes sorties à ton application d’agenda.' },
  {
    what: 'Position',
    detail: 'Demandée seulement quand tu touches « Près de moi » ou la carte, si tu l’autorises. Elle sert à la recherche du moment et n’est pas enregistrée dans ton compte.',
  },
  { what: 'Journaux techniques', detail: 'Adresse IP, pages demandées, erreurs : nécessaires au fonctionnement et à la sécurité du site.' },
  {
    what: 'Mesure d’audience',
    detail: 'Sur le site et dans l’appli, des compteurs par jour tenus par nos soins, sans cookie ni stockage sur ton appareil : pages vues, site d’où l’on vient, type d’appareil, version de l’appli, page d’où part une inscription (sans lien avec le compte créé), nombre de clics vers chaque billetterie, de recherches sans résultat, de critères changés, d’idées trouvées par « Trois choix », de sorties gardées, de messages de partage préparés, de questionnaires de la lettre commencés ou terminés, et de publicités ouvertes ou masquées (sans lien avec le visiteur : ni le texte cherché, ni la station, ni la sortie gardée, ni le lien partagé, ni tes réponses). Pour ne compter un visiteur qu’une fois par jour, ton adresse IP et le type de ton navigateur deviennent une empreinte mêlée à une clé tirée au hasard ; clé et empreinte sont supprimées dès le lendemain et ne servent à rien d’autre. Le signal « Global Privacy Control » de ton navigateur arrête ce comptage sur le site.',
  },
]

const PROCESSORS: Array<{ name: string; role: string; where?: string }> = [
  { name: 'Supabase', role: 'Base de données et authentification', where: 'Union européenne (Paris, AWS eu-west-3)' },
  { name: 'Vercel', role: 'Hébergement du site (Vercel Inc., États-Unis)' },
  { name: 'Resend', role: 'Envoi des e-mails (alertes, lettre)' },
  { name: 'Mapbox', role: 'Affichage des cartes (ton navigateur charge les cartes depuis Mapbox)' },
  {
    name: 'Anthropic',
    role: 'Compréhension des recherches écrites en langage naturel : seul le texte de la recherche est transmis, sans identifiant',
  },
  { name: 'Google', role: 'Connexion avec Google, uniquement si tu la choisis ; envoi des notifications sur Android (Firebase Cloud Messaging)' },
  { name: 'Apple', role: 'Connexion avec Apple, uniquement si tu la choisis ; envoi des notifications sur iPhone' },
  { name: 'Expo (650 Industries)', role: 'Acheminement des notifications de l’appli vers Apple et Google (États-Unis) : le jeton de l’appareil et le texte de la notification' },
  {
    name: 'Spotify',
    role: 'Import de tes artistes, uniquement si tu le choisis : on lit les noms d’artistes, aucun jeton d’accès n’est conservé',
  },
]

export default function ConfidentialitePage() {
  return (
    <article className="mx-auto max-w-3xl px-4 pb-16 pt-8 sm:pt-12">
      <p className="t-micro font-semibold text-accent">Données personnelles</p>
      <h1 className="t-display mt-2 text-ink">Politique de confidentialité</h1>
      <p className="t-small mt-2 text-text-muted">Dernière mise à jour : {LAST_UPDATE}</p>

      <div className="t-body mt-8 space-y-10 leading-relaxed text-ink-soft">
        <p className="t-body rounded-xl border border-border bg-surface p-4">
          En bref : on collecte le minimum pour faire marcher ton compte et tes alertes, on ne revend jamais tes données, et tu
          peux te désinscrire des alertes en un clic depuis chaque e-mail.
        </p>

        <Section id="responsable" title="Responsable du traitement">
          <p>
            JUNO, SARL au capital de 10 000 €, 21 rue du Buisson Saint-Louis, 75010 Paris, RCS Paris 990 995 136, éditrice de
            Paname Club. Contact : <A href="mailto:contact@panameclub.fr">contact@panameclub.fr</A>. Voir aussi les{' '}
            <Link href="/mentions-legales" className="font-semibold text-accent underline underline-offset-2">
              mentions légales
            </Link>
            .
          </p>
        </Section>

        <Section id="donnees" title="Les données que nous traitons">
          <p>Tu peux consulter les sorties sans compte. Les données ci-dessous ne concernent que ce que tu choisis d’utiliser.</p>
          <dl className="t-body divide-y divide-border rounded-xl border border-border bg-surface">
            {DATA.map((d) => (
              <div key={d.what} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:gap-4">
                <dt className="shrink-0 font-semibold text-ink sm:w-52">{d.what}</dt>
                <dd>{d.detail}</dd>
              </div>
            ))}
          </dl>
          <p>
            Sans compte, les goûts que tu choisis et les sorties que tu gardes restent dans ton navigateur (stockage local), pour afficher
            « Pour toi » et « Mes sorties ». Si tu te connectes, ces sorties rejoignent ton compte et sont effacées du navigateur.
          </p>
        </Section>

        <Section id="finalites" title="Pourquoi, et sur quelle base">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="font-semibold text-ink">Faire fonctionner ton compte et tes alertes</strong> (connexion, sorties
              gardées, artistes et lieux suivis, e-mails d’alerte, sélection personnalisée) : exécution du service que tu
              demandes.
            </li>
            <li>
              <strong className="font-semibold text-ink">Notifications sur l’appareil</strong> : ton consentement, donné en les
              activant ; tu peux le retirer à tout moment dans « Mes artistes » ou dans les réglages de ton navigateur.
            </li>
            <li>
              <strong className="font-semibold text-ink">La lettre Paname</strong> : ton consentement (inscription confirmée par
              e-mail, ou activée depuis ton compte), retirable en un clic dans chaque lettre.
            </li>
            <li>
              <strong className="font-semibold text-ink">Sécurité et bon fonctionnement</strong> (journaux techniques,
              prévention des abus, mesure d’audience sans cookie) : notre intérêt légitime.
            </li>
          </ul>
          <p>Nous ne faisons pas de publicité ciblée et nous ne revendons, ne louons ni ne cédons tes données à personne.</p>
          <p>
            Paname Club affiche parfois une publicité pour Juno, la société qui l’édite. Elle dépend de la page et du jour, jamais de
            toi. Si tu la masques, ton navigateur s’en souvient 30 jours.
          </p>
        </Section>

        <Section id="conservation" title="Combien de temps">
          <ul className="list-disc space-y-2 pl-5">
            <li>Compte et données associées : tant que ton compte existe, jusqu’à sa suppression.</li>
            <li>Abonnements aux notifications : supprimés dès que tu les désactives, que tu te déconnectes de l’appli, ou que ton navigateur ou ton téléphone les invalide.</li>
            <li>La lettre Paname : jusqu’à ta désinscription. On garde ensuite ton adresse uniquement pour ne plus t’écrire.</li>
            <li>Invitations « On y va ? » et réponses : effacées 30 jours après la sortie (la dernière, quand il y en a plusieurs).</li>
            <li>Recherches suivies et réponses « Tu y es allé ? » : jusqu’à ce que tu retires la recherche ou supprimes ton compte.</li>
            <li>Lien d’agenda : jusqu’à ce que tu en crées un autre ou que tu supprimes ton compte.</li>
            <li>Journaux techniques : 12 mois au maximum.</li>
          </ul>
        </Section>

        <Section id="prestataires" title="Nos prestataires">
          <p>Ils traitent les données uniquement pour notre compte et selon nos instructions.</p>
          <ul className="t-body divide-y divide-border rounded-xl border border-border bg-surface">
            {PROCESSORS.map((p) => (
              <li key={p.name} className="px-4 py-3">
                <span className="font-semibold text-ink">{p.name}</span> — {p.role}.{' '}
                {p.where && <span className="text-text-secondary">Localisation : {p.where}.</span>}
              </li>
            ))}
          </ul>
          <p>
            Certains prestataires sont situés hors de l’Union européenne, notamment aux États-Unis. Ces transferts sont encadrés
            par les clauses contractuelles types de la Commission européenne ou par le Data Privacy Framework UE–États-Unis
            lorsque le prestataire y adhère.
          </p>
        </Section>

        <Section id="cookies" title="Cookies et stockage local">
          <p>
            Paname Club n’utilise pas de cookie publicitaire ni de traceur tiers. Nous utilisons seulement des cookies
            nécessaires : ceux de ta session de connexion, et deux cookies temporaires qui retiennent l’alerte que tu as
            demandée le temps que tu te connectes (1 heure au plus), puis affichent sa confirmation (15 minutes au plus). Ils ne demandent pas de consentement.
          </p>
        </Section>

        <Section id="alertes" title="Alertes : se désinscrire">
          <p>
            Chaque e-mail d’alerte contient un lien de désinscription en un clic, sans connexion. Tu peux aussi choisir tes
            canaux et tes moments d’alerte, ou ne plus suivre un artiste, dans{' '}
            <Link href="/compte/artistes" className="font-semibold text-accent underline underline-offset-2">
              Mes artistes
            </Link>
            .
          </p>
        </Section>

        <Section id="droits" title="Tes droits">
          <p>
            Tu disposes d’un droit d’accès, de rectification, d’effacement, d’opposition, de limitation et de portabilité de tes
            données. Pour les exercer, écris à <A href="mailto:contact@panameclub.fr">contact@panameclub.fr</A> depuis l’adresse
            de ton compte ; nous répondons dans un délai d’un mois.
          </p>
          <p>
            Suppression du compte : directement dans l’appli (Profil → Mon compte), sur la page{' '}
            <Link href="/suppression-compte" className="font-semibold text-accent underline underline-offset-2">
              Supprimer mon compte
            </Link>{' '}
            ou sur simple demande à <A href="mailto:contact@panameclub.fr">contact@panameclub.fr</A>. Ton compte et les données
            associées (suivis, sorties gardées, avis, réglages, abonnements aux notifications) sont alors supprimés.
          </p>
          <p>
            Si tu estimes que tes droits ne sont pas respectés, tu peux adresser une réclamation à la CNIL (
            <A href="https://www.cnil.fr">cnil.fr</A>).
          </p>
        </Section>
      </div>
    </article>
  )
}
