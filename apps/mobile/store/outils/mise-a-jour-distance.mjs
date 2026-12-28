/**
 * Envoie le code présent aux applis déjà installées, sans passer par les stores.
 *
 *   node store/outils/mise-a-jour-distance.mjs "Ce que change cette mise à jour"            vérifie, n'envoie rien
 *   node store/outils/mise-a-jour-distance.mjs "Ce que change cette mise à jour" --envoyer  envoie en production
 *
 * `eas update` ne lit PAS les variables d'eas.json (connexion Supabase et Google, adresse du site) : publié sans
 * elles, le code priverait tout le monde de connexion. Ce script les reprend du profil « production ».
 *
 * Retour arrière, vers le code livré par les stores :
 *   npx eas-cli update:roll-back-to-embedded --channel production --runtime-version 2.0.0
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const dossier = fileURLToPath(new URL('../..', import.meta.url))
const [message, ...options] = process.argv.slice(2)
if (!message || message.startsWith('--')) throw new Error('Dis en une phrase ce que change la mise à jour.')
if (execFileSync('git', ['status', '--porcelain', '.'], { cwd: dossier, encoding: 'utf8' }).trim()) {
  throw new Error('Des fichiers ne sont pas enregistrés dans git : la mise à jour ne correspondrait à aucune version.')
}

const { build } = JSON.parse(readFileSync(`${dossier}/eas.json`, 'utf8'))
const reglages = { ...build.base.env, ...build.production.env }
const attendus = ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID', 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID']
const absents = attendus.filter((n) => !reglages[n])
if (absents.length) throw new Error(`Réglages absents d'eas.json : ${absents.join(', ')}`)

const args = ['eas-cli', 'update', '--channel', build.production.channel, '--environment', 'production', '--message', message, '--non-interactive']
console.log(`Réglages repris : ${attendus.join(', ')}\nCommande : npx ${args.join(' ')}`)
if (!options.includes('--envoyer')) console.log('Rien envoyé. Ajoute --envoyer pour publier.')
else process.exitCode = spawnSync('npx', args, { cwd: dossier, stdio: 'inherit', env: { ...process.env, ...reglages } }).status ?? 1
