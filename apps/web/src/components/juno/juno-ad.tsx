'use client'

import Image from 'next/image'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowRight, X } from 'lucide-react'
import { compterPub } from '@/components/layout/page-counter'
import { HIDDEN_KEY as KEY, HIDDEN_MS, JUNO, adsHidden, type JunoAd, type JunoPlace } from '@/lib/juno'
import { cn } from '@/lib/utils'

const HIDDEN = 'pc:pubs-masquees'
/** Navigateur qui refuse le stockage : masquées jusqu'à la fermeture de la page. */
let hiddenAt: string | null = null

function shown(): boolean {
  let raw = hiddenAt
  try {
    raw = window.localStorage.getItem(KEY) ?? raw
  } catch {
    // Stockage refusé : on s'en tient à la page ouverte.
  }
  return !adsHidden(raw, Date.now())
}

function subscribe(change: () => void) {
  window.addEventListener(HIDDEN, change)
  window.addEventListener('storage', change)
  return () => {
    window.removeEventListener(HIDDEN, change)
    window.removeEventListener('storage', change)
  }
}

function hideAds() {
  hiddenAt = String(Date.now())
  try {
    window.localStorage.setItem(KEY, hiddenAt)
  } catch {
    // idem
  }
  window.dispatchEvent(new Event(HIDDEN))
}

/** Le cadrage de chaque photo : affiche au téléphone et à l'ordinateur, bande, puis vignette du haut. */
const CROP: Record<JunoAd, { poster: string; band: string; top: string }> = {
  mariage: { poster: 'object-[50%_40%] lg:object-[50%_55%]', band: 'object-[42%_50%] lg:object-[50%_50%]', top: 'object-[46%_42%]' },
  fete: { poster: 'object-[50%_27%] lg:object-[50%_30%]', band: 'object-[50%_30%] lg:object-[50%_40%]', top: 'object-[50%_30%]' },
  studio: { poster: 'object-[50%_40%] lg:object-[50%_30%]', band: 'object-[18%_30%] lg:object-[50%_12%]', top: 'object-[22%_25%]' },
}

/** Le logo de Juno, tracé d'origine. */
function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="46 0 116 200" fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" className={cn('w-auto shrink-0', className)} aria-hidden>
      <path
        transform="translate(54 3)"
        d="M 0 19.5 C 0 19.5 4.066 21.513 9 28.5 C 13.934 35.487 9.625 39 15 46.5 C 20.375 54 28.581 56.584 29.5 58 C 30.419 59.416 26.5 62.818 26.5 64.5 C 26.5 66.182 31.125 67 30.5 70.5 C 29.875 74 25.323 77.5 23.5 77.5 C 21.677 77.5 22.546 76.335 24 76 C 25.454 75.665 30.75 75 31 77.5 C 31.25 80 27.5 81.625 26.5 86.5 C 25.5 91.375 28.375 93.375 26.5 97 C 24.625 100.625 19.5 100.5 19.5 100.5 C 19.5 100.5 10.75 100.375 6.5 104.5 C 2.25 108.625 -1.22 113.134 2.5 123.5 C 6.22 133.866 38.125 153.875 47.5 163.5 C 52.188 168.313 55.868 174.756 56.5 179.5 C 57.764 188.988 53.5 192.875 49 192.5 C 44.5 192.125 40 188.75 40 181 C 40 173.25 42.25 171.375 51 160 C 59.75 148.625 64.701 144.991 78 132.5 C 91.299 120.009 93.625 119.125 100 106 C 106.375 92.875 103.066 81.977 92.5 73.5 C 81.934 65.023 72.349 72.1 68.5 74 C 64.651 75.9 60.875 78.5 56.5 78 C 52.125 77.5 51 74.678 51 72 C 51 69.322 51 68.75 49.5 66.5 C 48 64.25 45.625 64.125 44.5 62.5 C 43.375 60.875 47.625 57.375 49 56 C 50.375 54.625 51.625 56.375 50 57 C 48.375 57.625 43.5 58.25 41 58 C 38.5 57.75 41.5 52.125 39 50 C 36.5 47.875 30.708 52.732 30 49 C 29.646 47.134 30.662 41.799 31 39 C 31.338 36.201 31 35.938 31 30.5 C 31 19.623 27.893 23.708 26 15.5 C 24.107 7.292 30 0 30 0"
      />
    </svg>
  )
}

/** `served` : la pub est déjà dans la page servie. Sinon elle arrive dans le navigateur, et ne clignote pas chez qui les a masquées. */
function useJunoAd(ad: JunoAd, place: JunoPlace, served = false) {
  const visible = useSyncExternalStore(subscribe, shown, () => served)
  const [closed, setClosed] = useState(false)
  return {
    visible,
    /** Vrai là où la croix vient d'être touchée : on le dit à la place de la pub. */
    closed,
    open: () => compterPub('pub_juno_clic', ad, place),
    close: () => {
      compterPub('pub_juno_masquee', ad, place)
      setClosed(true)
      hideAds()
    },
  }
}

function Closed() {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  return (
    <p ref={ref} tabIndex={-1} className="sr-only">
      Publicités masquées pendant 30 jours.
    </p>
  )
}

function Close({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Masquer les publicités" className="group absolute right-0 top-0 grid h-13 w-13 place-items-center">
      <span className="grid h-8 w-8 place-items-center rounded-full bg-paper/62 text-ink transition-colors group-hover:bg-paper">
        <X className="h-4 w-4" strokeWidth={2.2} aria-hidden />
      </span>
    </button>
  )
}

const BUTTON = 't-small inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4.5 font-bold text-paper transition-colors hover:bg-ink-soft'

/** Lu avant le premier affichage : chez qui a masqué les pubs, la bande du haut ne prend jamais de place. */
const HIDE_EARLY = `try{var h=Number(localStorage.getItem('${KEY}'));if(h>0&&Math.abs(Date.now()-h)<${HIDDEN_MS})document.currentScript.parentElement.hidden=true}catch(e){}`

/**
 * La bande fine sous le menu : accueil, Ce soir, Agenda et fiches (PUB-002). Elle part avec la page.
 * Servie avec la page : sa place est prise dès l'ouverture, et rien ne saute.
 */
export function JunoTop({ ad, className }: { ad: JunoAd; className?: string }) {
  const { visible, closed, open, close } = useJunoAd(ad, 'haut', true)
  if (!visible) return closed ? <Closed /> : null
  const juno = JUNO[ad]
  return (
    <section
      aria-label="Publicité"
      data-juno={ad}
      data-juno-haut
      suppressHydrationWarning
      // Le fond va jusqu'aux bords de l'écran sans élargir la page. Photo et croix gardent leur taille quand on agrandit le texte : la place va aux mots.
      className={cn('relative flex min-h-14 items-center gap-[12px] py-1.5 pl-4 pr-1 [border-image:linear-gradient(var(--color-surface)_calc(100%-1px),var(--color-border)_0)_fill_0/0/0_100vmax] lg:gap-[16px]', className)}
    >
      {/* Seulement dans la page servie : ensuite, React sait déjà si les pubs sont masquées. */}
      <script type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: HIDE_EARLY }} />
      <Image src={`/juno/${ad}.webp`} alt="" width={72} height={40} loading="eager" className={cn('h-[40px] w-[40px] shrink-0 rounded-[10px] object-cover lg:w-[72px]', CROP[ad].top)} />
      <div className="min-w-0 flex-1 lg:flex lg:flex-wrap lg:items-center lg:gap-x-4">
        <p className="text-[0.9375rem] font-bold leading-5 text-white lg:text-base">{juno.head}</p>
        <p className="flex flex-wrap items-center gap-x-1.25 text-[0.8125rem] leading-[1.4] text-text-secondary lg:order-first lg:text-sm">
          Publicité ·
          <span className="inline-flex items-center gap-1 font-bold text-white">
            <Logo className="h-3.5" />
            {juno.signature}
          </span>
        </p>
        <p className="hidden text-[0.9375rem] text-text-secondary lg:block">{juno.short}</p>
        {/* Au téléphone, toute la bande ouvre Juno ; à l'ordinateur, le lien seul. */}
        <a
          href={juno.href}
          target="_blank"
          rel="sponsored noopener"
          onClick={open}
          className="text-[0.9375rem] font-bold text-white decoration-white/40 underline-offset-4 max-lg:absolute max-lg:inset-0 max-lg:-outline-offset-2 lg:inline-flex lg:min-h-11 lg:items-center lg:gap-1.5 lg:underline lg:hover:decoration-white"
        >
          <span className="max-lg:sr-only">{juno.action}</span>
          <ArrowRight className="h-4 w-4 shrink-0 max-lg:hidden" strokeWidth={2.2} aria-hidden />
        </a>
      </div>
      <ArrowRight className="h-[16px] w-[16px] shrink-0 text-white max-[359px]:hidden lg:hidden" strokeWidth={2.2} aria-hidden />
      <button type="button" onClick={close} aria-label="Masquer les publicités" className="relative grid h-[44px] w-[44px] shrink-0 place-items-center rounded-full text-text-secondary transition-colors hover:text-ink">
        <X className="h-4 w-4" strokeWidth={2.2} aria-hidden />
      </button>
    </section>
  )
}

/** L'affiche, tout en bas de l'accueil et des fiches. */
export function JunoPoster({ ad, place }: { ad: JunoAd; place: 'accueil' | 'fiche' }) {
  const { visible, closed, open, close } = useJunoAd(ad, place)
  if (!visible) return closed ? <Closed /> : null
  const juno = JUNO[ad]
  return (
    <section aria-label="Publicité" data-juno={ad} className="relative mx-4 mt-10 overflow-hidden rounded-xl bg-surface lg:mt-12 lg:flex lg:min-h-80 lg:items-center lg:rounded-2xl">
      <div className="relative h-[214px] md:h-80 lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-[56%]">
        <Image src={`/juno/${ad}.webp`} alt="" fill sizes="(max-width: 1023px) 100vw, 700px" className={cn('object-cover', CROP[ad].poster)} />
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-surface to-surface/0 lg:hidden" />
      </div>
      <span aria-hidden className="absolute inset-0 hidden bg-[linear-gradient(to_right,var(--color-surface)_44%,rgb(23_21_31/.55)_53%,rgb(23_21_31/0)_66%)] lg:block" />
      <p className="t-micro absolute left-3 top-3 rounded-full bg-paper/62 px-2.5 font-semibold normal-case leading-6 tracking-normal text-ink lg:left-auto lg:right-14 lg:top-3.5">Publicité</p>
      <div className="relative px-4.5 pb-4.5 pt-0.5 lg:w-[min(516px,44%)] lg:py-8 lg:pl-9 lg:pr-0">
        <p className="flex items-center gap-1.75 text-sm font-bold tracking-[.02em] text-white">
          <Logo className="h-5.5 lg:h-6.5" />
          {juno.signature}
        </p>
        <p className="t-title2 mt-2 text-white lg:mt-3">{juno.title}</p>
        <p className="t-small mb-3.5 mt-1.5 text-text-secondary lg:mb-4.5 lg:mt-2 lg:text-[1.0625rem] lg:leading-[1.55]">{juno.text}</p>
        <a href={juno.href} target="_blank" rel="sponsored noopener" onClick={open} className={BUTTON}>
          {juno.action}
          <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden />
        </a>
      </div>
      <Close onClick={close} />
    </section>
  )
}

/** La bande, dans Ce soir et Agenda : une ligne de la liste, qui ne ressemble pas à une sortie. */
export function JunoBand({ ad }: { ad: JunoAd }) {
  const { visible, closed, open, close } = useJunoAd(ad, 'liste')
  if (!visible) return closed ? <li className="sr-only"><Closed /></li> : null
  const juno = JUNO[ad]
  return (
    <li className="py-3.5 lg:col-span-full">
      <section aria-label="Publicité" data-juno={ad} className="relative isolate flex min-h-[148px] items-center overflow-hidden rounded-[1rem] bg-surface lg:min-h-[132px] lg:rounded-xl">
        <div className="absolute inset-y-0 right-0 -z-10 w-[52%] lg:w-[42%]">
          <Image src={`/juno/${ad}.webp`} alt="" fill sizes="(max-width: 1023px) 52vw, 530px" className={cn('object-cover', CROP[ad].band)} />
        </div>
        <span aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,var(--color-surface)_48%,rgb(23_21_31/.72)_64%,rgb(23_21_31/0)_84%)] lg:bg-[linear-gradient(to_right,var(--color-surface)_58%,rgb(23_21_31/.5)_67%,rgb(23_21_31/0)_80%)]" />
        <div className="w-[234px] max-w-[66%] py-3 pl-4 lg:flex lg:w-auto lg:max-w-none lg:items-center lg:gap-8 lg:pl-7">
          <div className="lg:max-w-[470px]">
            <p className="flex flex-wrap items-center gap-x-1.5 text-[0.8125rem] leading-[1.4] text-text-secondary lg:text-sm">
              Publicité ·
              <span className="inline-flex items-center gap-1 font-bold text-white">
                <Logo className="h-4 lg:h-4.5" />
                {juno.signature}
              </span>
            </p>
            <p className="t-title3 mt-1.5 text-balance text-white lg:mt-1 lg:text-[1.3125rem]">{juno.title}</p>
            <p className="t-small mt-0.75 text-text-secondary lg:mt-0.5">{juno.short}</p>
          </div>
          {/* Au téléphone, toute la bande ouvre Juno ; à l'ordinateur, le bouton seul. */}
          <a
            href={juno.href}
            target="_blank"
            rel="sponsored noopener"
            onClick={open}
            className="t-small max-lg:outline-none max-lg:after:absolute max-lg:after:inset-0 max-lg:after:rounded-[1rem] max-lg:after:-outline-offset-2 max-lg:after:outline-accent max-lg:focus-visible:after:outline-2 lg:inline-flex lg:min-h-11 lg:shrink-0 lg:items-center lg:gap-2 lg:rounded-full lg:bg-ink lg:px-4.5 lg:font-bold lg:text-paper lg:transition-colors lg:hover:bg-ink-soft"
          >
            <span className="sr-only">{juno.title} </span>
            <span className="max-lg:sr-only">{juno.action}</span>
            <ArrowRight className="h-4 w-4 shrink-0 max-lg:hidden" strokeWidth={2.2} aria-hidden />
          </a>
        </div>
        <Close onClick={close} />
      </section>
    </li>
  )
}
