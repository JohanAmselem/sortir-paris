/** Feuille de partage du téléphone, sinon copie. Rend ce qu'il faut dire à la personne. */
export async function shareText(text: string): Promise<string | null> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text })
      return null
    } catch (err) {
      if ((err as Error).name === 'AbortError') return null
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'Message copié : colle-le dans ta conversation. Les réponses arrivent dans Mes sorties.'
  } catch {
    return text
  }
}
