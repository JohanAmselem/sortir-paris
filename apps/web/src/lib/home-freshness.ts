/**
 * L'accueil de l'appli resté ouvert (APP-001) : quand faut-il le recharger ? Pur, partagé avec l'appli.
 */
import { isDeepNight, parisISODate } from './paris-time'

/** Au-delà, l'accueil se relit tout seul. */
export const HOME_MAX_AGE_MS = 30 * 60_000

/** Le jour affiché, à Paris. De minuit à 4 h l'accueil parle de « cette nuit » : c'est un autre écran. */
export const homeDay = (now: Date): string => `${parisISODate(now)}${isDeepNight(now) ? ' nuit' : ''}`

/** Un autre jour que celui affiché : ce qu'on voit est faux. */
export const isOtherDay = (loadedAt: number, now: Date): boolean => loadedAt > 0 && homeDay(new Date(loadedAt)) !== homeDay(now)

/** Vrai quand la date a changé, ou après 30 minutes sans rafraîchissement. */
export const homeIsStale = (loadedAt: number, now: Date): boolean => loadedAt > 0 && (isOtherDay(loadedAt, now) || now.getTime() - loadedAt >= HOME_MAX_AGE_MS)
