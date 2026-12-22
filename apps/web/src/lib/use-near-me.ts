'use client'

import { useCallback, useState } from 'react'

export type NearState = { status: 'idle' | 'loading' | 'ok' } | { status: 'error'; message: string }

/** Position demandée au clic, jamais au chargement. Arrondie à ~100 m avant tout envoi. */
export function useNearMe() {
  const [near, setNear] = useState<NearState>({ status: 'idle' })
  const locate = useCallback(
    () =>
      new Promise<{ lat: number; lng: number } | null>((resolve) => {
        if (!('geolocation' in navigator)) {
          setNear({ status: 'error', message: 'Ton navigateur ne donne pas ta position.' })
          return resolve(null)
        }
        setNear({ status: 'loading' })
        navigator.geolocation.getCurrentPosition(
          (p) => {
            setNear({ status: 'ok' })
            resolve({ lat: Number(p.coords.latitude.toFixed(3)), lng: Number(p.coords.longitude.toFixed(3)) })
          },
          (err) => {
            setNear({
              status: 'error',
              message: err.code === err.PERMISSION_DENIED ? 'Autorise la position dans ton navigateur pour voir ce qui est près de toi.' : 'Position introuvable. Réessaie dans un instant.',
            })
            resolve(null)
          },
          { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 }
        )
      }),
    []
  )
  return { near, locate, setNear }
}
