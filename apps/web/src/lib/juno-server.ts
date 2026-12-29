import 'server-only'
import { flagOn } from '@/lib/letter/store'

/** L'interrupteur des pubs pour Juno. Éteint, absent ou illisible : aucune pub, et la page s'affiche quand même. */
export const junoOn = (): Promise<boolean> => flagOn('pub_juno').catch(() => false)
