'use client'

import { Share2, Check } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { compterPartage } from '@/components/layout/page-counter'

interface ShareButtonProps {
  title: string
  /** Ce qui accompagne le lien : titre, date complète, lieu et prix. */
  text?: string
  url?: string
  className?: string
}

export function ShareButton({ title, text, url, className }: ShareButtonProps) {
  const [copied, setCopied] = useState(false)
  const done = text ? 'Texte et lien copiés' : 'Lien copié'

  const handleShare = async () => {
    compterPartage('lien')
    const shareUrl = url || window.location.href
    const message = text ? `${text}\n${shareUrl}` : shareUrl

    // Try native share first (mobile)
    if (navigator.share) {
      try {
        await navigator.share({ title, text: text || title, url: shareUrl })
        return
      } catch {
        // User cancelled or not supported
      }
    }

    // Fallback: copy to clipboard
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback fallback
      const input = document.createElement('input')
      input.value = text ? `${text.replace(/\n/g, ' · ')} ${shareUrl}` : shareUrl
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      document.body.removeChild(input)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <button
      type="button"
      onClick={handleShare}
      className={cn(
        'flex h-11 w-11 items-center justify-center rounded-full border border-border-strong bg-surface transition-colors hover:border-ink active:scale-95',
        className
      )}
      aria-label={copied ? done : 'Partager'}
    >
      {copied ? <Check className="h-[18px] w-[18px] text-success" aria-hidden /> : <Share2 className="h-[18px] w-[18px] text-ink" aria-hidden />}
      <span className="sr-only" aria-live="polite">{copied ? done : ''}</span>
    </button>
  )
}
