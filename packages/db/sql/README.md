# Migrations SQL (refonte octobre 2026)

Ces fichiers sont à appliquer **dans l’ordre**, sur la base Supabase de production, **avant** de déployer la branche `refonte/p0-p3`. Chaque fichier peut être rejoué : ils sont idempotents.

Ils ont été rejoués sur une copie locale du schéma de production (PGlite, Postgres 17) avec un échantillon réel de données. Les trois passent, et 0005 rejoué une seconde fois ne change plus rien.

| Fichier | Quoi | Risque |
|---|---|---|
| `0003_security_rls.sql` | Active le RLS sur toutes les tables et retire tous les droits des rôles `anon` et `authenticated`. Le site lit et écrit uniquement côté serveur avec le rôle `postgres`, propriétaire des tables et BYPASSRLS (vérifié). Supabase côté navigateur ne sert qu’à l’authentification. | Faible |
| `0004_data_quality_schema.sql` | Nouvelles colonnes : `price_status`, `time_known`, `quality_reasons`, `last_seen_at`, `canonical_event_id`, et côté lieux `normalized_name`, `geocode_*`, `canonical_venue_id`. Ajoute aussi : contraintes CHECK, arrondissements calculés depuis le code postal, coordonnées « centre de Paris » remises à zéro, table `newsletter_subscribers` (qui manquait), préférences en `text[]`, index (5 créés, 6 doublons supprimés), `statement_timeout` de 15 s sur le rôle `postgres`. | Moyen : la table `events` est verrouillée quelques secondes pendant les ALTER et les index |
| `0005_data_cleanup.sql` | Corrige les heures de paris_opendata (le flux annonçait `+00:00` pour des heures de Paris). Puis expire les événements passés, rejette les articles Le Bonbon, les événements hors Île-de-France et les salons professionnels, corrige les faux « gratuit » d’InfoConcert, et met en brouillon les prix et durées aberrants. Aucun DELETE : chaque mise à l’écart est tracée dans `quality_reasons`. | Faible |

### Lot 1 « Données » (9 octobre 2026)

| Fichier | Quoi | Risque |
|---|---|---|
| `0007_categories.sql` | Ajoute les catégories `soirees` (Soirées & clubs) et `sport` (Sport & bien-être), positions 11 et 12. Les scrapers les produisent déjà ; sans ce fichier ces événements restent sans catégorie. | Faible |
| `0008_data_cleanup_lot1.sql` | Codes postaux de lieux remis sur 5 chiffres (ou NULL), lieux fictifs (« Adresse communiquée à l'inscription ») et hors zone 75/92/93/94 rejetés, titres « ANNULÉ / reporté » passés en `cancelled`, prix aberrants (> 1 000 €, année lue comme prix) remis à « inconnu », heures 00:00 / 23:59 marquées inconnues. Aucun DELETE, événements avec activité membre jamais touchés, lots de 5 000 lignes. | Faible |

Ordre : `0007` puis `0008`, puis `cd scrapers && python cron.py --post` (liaison des lieux,
géocodage par nom, séries, dédoublonnage, reclassement des catégories).

### Lot 4B « Suivis » (9 octobre 2026)

| Fichier | Quoi | Risque |
|---|---|---|
| `0009_follows.sql` | Nouvelle table `user_follows` (un membre suit un lieu canonique ou un artiste / une œuvre, terme normalisé), colonnes `last_seen_at` (« Nouveautés pour toi ») et `last_notified_at` (réservée à un futur envoi d'alertes), index sur `user_id` et `venue_id`, unicité par (membre, type, cible). Index partiel `venues(canonical_venue_id)` pour retrouver les alias d'un lieu. RLS activé, aucun droit `anon` / `authenticated` (comme 0003). | Faible : table neuve ; l'index sur `venues` (petite table) prend quelques millisecondes |

À appliquer **avant** de déployer le code du lot 4B : sans la table, les pages `/compte` et `/club` affichent « données indisponibles » pour les suivis et les boutons « Suivre » échouent.

### Appli mobile (21 novembre 2026)

| Fichier | Quoi | Risque |
|---|---|---|
| `0012_appli_mobile.sql` | `push_subscriptions` accueille les jetons de l'appli : colonnes `kind` (`web` par défaut, `expo`), `platform`, `last_seen_at` ; `p256dh` / `auth` deviennent facultatives (toujours exigées pour `kind = 'web'`, par contrainte). `alert_settings` : `notify_drop` (vrai par défaut) et `drop_notified_week`. Additive, rejouable, aucune donnée modifiée. | Faible : ALTER sur deux petites tables |

À appliquer **avant** de déployer `feat/appli-mobile` : le code lit ces colonnes (envoi des alertes, réglages).
Retour arrière : `0012_appli_mobile_RETOUR_ARRIERE.sql`, après avoir redéployé un code qui ne les lit plus.

### Mesure des visites (28 décembre 2026)

| Fichier | Quoi | Risque |
|---|---|---|
| `0016_mesure_visites.sql` | Compteurs par jour (visiteurs, pages, provenances, appareils, appli), sans cookie ni donnée sur une personne ; empreinte du jour oubliée le lendemain. Interrupteur `app_flags.mesure_visites`, allumé. Lus par `GET /api/totaux` (clé `TOTAUX_SECRET`). | Faible : trois tables neuves, aucune table existante touchée |

À appliquer **avant** de déployer le code. Retour arrière : `0016_mesure_visites_RETOUR_ARRIERE.sql`.

### État du billet (29 décembre 2026)

| Fichier | Quoi | Risque |
|---|---|---|
| `0017_etat_du_billet.sql` | Sur `events` : ce que la source dit du billet (« complet », en vente, inconnu), l’état retenu pour la fiche affichée, et le contrôle quotidien des liens de billetterie. | Faible : sept colonnes ajoutées, « inconnu » partout au départ ; aucune sortie modifiée |

À appliquer **avant** de déployer `feat/audit-29-12` : le site et l’import lisent ces colonnes.
Retour arrière : `0017_etat_du_billet_RETOUR_ARRIERE.sql`, après avoir redéployé un code qui ne les lit plus.

### Audit du 29 décembre 2026 : la suite

| Fichier | Quoi | Risque |
|---|---|---|
| `0018_seances_nature_prix.sql` | Vraies séances, nature d’une fiche, sens de son prix. | Faible : ajouts seulement |
| `0019_liens_sans_compte.sql` | Proposer une sortie sans compte. | Faible |
| `0020_controle_du_catalogue.sql` | Corrections à la main, contrôles, paires et titres. | Faible : tables nouvelles, une correction garde sa valeur dans `events` |
| `0021_signalements_et_sorties_relues.sql` | Signaler une erreur, sorties relues le soir. | Faible : tables nouvelles |
| `0022_lettre_frequence_lieux_artistes.sql` | Rythme de la lettre, lieux et artistes choisis sans compte. La lettre reste éteinte. | Faible : trois colonnes, « chaque semaine » pour les abonnés d’aujourd’hui |
| `0023_pub_juno.sql` | L’interrupteur des pubs pour Juno, éteint. | Faible : une ligne dans `app_flags` |

À appliquer dans l’ordre, **avant** de déployer `feat/audit-29-12`. Chacun a son `_RETOUR_ARRIERE.sql`, à jouer après avoir remis en ligne le code d’avant.

## Appliquer

Supabase, SQL Editor : coller le contenu de chaque fichier dans l’ordre, puis *Run*. Ou en ligne de commande :

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f packages/db/sql/0003_security_rls.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f packages/db/sql/0004_data_quality_schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f packages/db/sql/0005_data_cleanup.sql
```

## Juste après

1. **Lancer le pipeline une fois à la main**, pour ré-ingérer avec le nouveau contrat de données et reconstruire Meilisearch :
   ```bash
   cd scrapers && python cron.py --all && python cron.py --post
   ```
   Ou depuis GitHub : Actions → Daily Scraper → *Run workflow*.
2. **Contrôler** : *Advisors* de Supabase (sécurité et performance), puis `select status, count(*) from events group by 1;`.
3. **Retour arrière** : 0003 se défait en remettant les GRANT. 0005 se défait avec `update events set status='active' where quality_reasons ? '<raison>'`. 0004 ajoute seulement des colonnes, des contraintes et des index.
