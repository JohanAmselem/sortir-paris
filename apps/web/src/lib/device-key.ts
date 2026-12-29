const KEY = 'pc_appareil'
let memory: string | null = null

/** Un numéro tiré au hasard, gardé dans ce navigateur : il limite les liens créés sans compte (PAR-003). */
export function deviceKey(): string {
  try {
    const known = localStorage.getItem(KEY)
    if (known && /^[0-9a-f]{32}$/.test(known)) return known
  } catch {
    // Stockage refusé : le numéro ne vaut que pour cette page.
  }
  memory ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  try {
    localStorage.setItem(KEY, memory)
  } catch {
    // idem
  }
  return memory
}
