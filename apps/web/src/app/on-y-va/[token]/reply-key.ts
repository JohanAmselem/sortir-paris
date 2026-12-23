/** La clé reste sur cet appareil : elle permet de changer d'avis sans compte. */
export function newReplyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
