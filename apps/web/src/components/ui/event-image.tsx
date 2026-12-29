'use client'

import Image from 'next/image'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { CATEGORY_BY_SLUG } from '@/lib/events/taxonomy'
import { isOptimizedImage } from '@/lib/image-hosts'
import { hdImageUrl } from '@/lib/images'
import { posterWords, wordSize } from '@/lib/poster-words'

interface EventImageProps {
  src: string | null
  alt: string
  sizes: string
  categorySlug?: string | null
  /** Titre écrit sur l'affiche de repli (sortie sans image). */
  title?: string
  /** Taille de l'affiche de repli : vignette, carte ou grande photo. */
  fallback?: 'sm' | 'md' | 'lg'
  /** Texte de l'affiche de repli en haut, quand un titre est déjà posé en bas de l'image. */
  fallbackTop?: boolean
  /** Repli sans texte (tuiles qui portent déjà leur libellé). */
  bare?: boolean
  priority?: boolean
  className?: string
}

/** Plus petite et plus grande taille d'un mot de l'affiche, en rem. */
const POSTER_SIZE = { sm: [0.5, 0.875], md: [0.875, 1.75], lg: [1.25, 3.5] } as const

/**
 * Photo de la sortie en grand format (hdImageUrl), ou une affiche typographique
 * quand la source n'en a pas ou qu'elle ne se charge pas : jamais d'image cassée,
 * jamais d'initiales.
 */
export function EventImage({ src, alt, sizes, categorySlug, title, fallback = 'md', fallbackTop = false, bare = false, priority, className }: EventImageProps) {
  const hd = hdImageUrl(src)
  const [failed, setFailed] = useState<string | null>(null)

  if (!hd || failed === hd) {
    const cat = categorySlug ? CATEGORY_BY_SLUG[categorySlug] : null
    // Décorative quand le titre est déjà à côté (alt="") : cachée aux lecteurs d'écran.
    const a11y = alt ? { role: 'img' as const, 'aria-label': alt } : { 'aria-hidden': true as const }
    return (
      <div
        className={cn(
          'absolute inset-0 flex flex-col overflow-hidden bg-linear-to-br from-accent-strong/45 via-night-soft to-paper',
          fallback === 'sm' ? 'p-2' : fallback === 'md' ? 'p-3' : 'p-5 md:p-8',
          fallbackTop ? (fallback === 'lg' ? 'justify-start pt-16 md:pt-8' : 'justify-start') : 'justify-end',
          className
        )}
        {...a11y}
      >
        {!bare && fallback !== 'sm' && title && <span className="t-micro text-accent-glow">{cat?.name ?? 'Paris'}</span>}
        {!bare && (
          <span className={cn('block w-full text-ink [container-type:inline-size]', fallback === 'md' ? 'mt-1' : fallback === 'lg' && 'mt-2')}>
            {posterWords(title || cat?.plural || 'Paris').map((word, i) => (
              // Le mot entier sur une ligne, à la taille du cadre ; trop long pour la taille minimum, il finit par « … ».
              <span
                key={i}
                className={cn('block truncate leading-[1.15]', fallback === 'sm' ? 'font-extrabold' : fallback === 'md' ? 't-title2' : 't-display')}
                style={{ fontSize: `clamp(${POSTER_SIZE[fallback][0]}rem, ${wordSize(word)}cqw, ${POSTER_SIZE[fallback][1]}rem)` }}
              >
                {word}
              </span>
            ))}
          </span>
        )}
      </div>
    )
  }
  return (
    <Image
      src={hd}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      unoptimized={!isOptimizedImage(hd)}
      onError={() => setFailed(hd)}
      className={cn('object-cover', className)}
    />
  )
}
