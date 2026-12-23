'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

const KEY = 'paname:mots-expliques'

/** Une phrase, la première fois : ce que font « Garder » et « J'y vais ». */
export function KeepHint({ className = '' }: { className?: string }) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    try {
      setShow(window.localStorage.getItem(KEY) !== '1')
    } catch {}
  }, [])
  if (!show) return null
  const close = () => {
    setShow(false)
    try {
      window.localStorage.setItem(KEY, '1')
    } catch {}
  }
  return (
    <p className={`t-small flex items-start gap-2 rounded-xl bg-accent-soft py-1 pl-3.5 pr-1 text-ink ${className}`}>
      <span className="py-2">
        <strong className="font-bold">Garder</strong>, c’est pour y penser. <strong className="font-bold">J’y vais</strong>, c’est décidé : on te le rappelle la veille.
      </span>
      <button type="button" onClick={close} aria-label="J’ai compris" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent hover:bg-accent/20">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </p>
  )
}
