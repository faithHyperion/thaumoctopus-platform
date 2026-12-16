/** Home frame layer: a decorative octopus canvas below the Conversation content, played by clicks on blank home space. */
import { useCallback, useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: the `useTheme` standard prop merge.
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import css from './HeroOctopus.module.css'

/** Interactive descendants whose clicks belong to the control, not to blank home space. */
const CONTROLS = [
  'button, a, input, textarea, select, label, [contenteditable]',
  '[role="button"], [role="dialog"], [role="menu"], [role="listbox"], [data-composer-card]',
].join(', ')

/** Click playback length; the octopus hops and its bubbles rush upward for this long. */
const BURST_MS = 1400

/** One rising bubble's fixed lane, speed, radius, and phase offset. */
interface Bubble {
  /** Horizontal lane across the octopus, 0..1. */
  lane: number
  /** Rise cycles per second. */
  speed: number
  /** Bubble radius relative to the octopus size. */
  radius: number
  /** Phase offset in seconds so lanes never rise in lockstep. */
  offset: number
}

/** The seven bubbles drawn around the octopus; deterministic so every mount looks the same. */
const BUBBLES: readonly Bubble[] = [
  { lane: 0.18, speed: 0.10, radius: 0.055, offset: 0.0 },
  { lane: 0.34, speed: 0.13, radius: 0.035, offset: 1.7 },
  { lane: 0.5, speed: 0.09, radius: 0.07, offset: 3.1 },
  { lane: 0.62, speed: 0.14, radius: 0.04, offset: 4.6 },
  { lane: 0.74, speed: 0.11, radius: 0.06, offset: 6.0 },
  { lane: 0.86, speed: 0.12, radius: 0.03, offset: 2.3 },
  { lane: 0.44, speed: 0.16, radius: 0.025, offset: 7.8 },
]

/** Control of one attached octopus decoration. */
export interface HeroOctopusHandle {
  /** Request one hop playback; ignored while playing or under reduced motion. */
  play: () => void
  /** Repaint at the next frame with the canvas's current computed ink; coalesced and ignored after disposal. */
  redraw: () => void
  /** Release frame work and observers; late frames are ignored. */
  dispose: () => void
}

const NO_OCTOPUS: HeroOctopusHandle = { play: () => {}, redraw: () => {}, dispose: () => {} }

/**
 * Bind one noninteractive, initially transparent home decoration.
 * Missing Canvas support returns a no-op handle, so home stays usable without decoration.
 * @param canvas - presentation-owned output, with its neutral ink supplied by CSS.
 * @returns the playback trigger and its teardown.
 */
function attachHeroOctopus(canvas: HTMLCanvasElement): HeroOctopusHandle {
  const context = canvas.getContext('2d')
  if (context === null) return NO_OCTOPUS
  const ctx = context
  const media = matchMedia('(prefers-reduced-motion: reduce)')
  let disposed = false
  let width = 0
  let height = 0
  let frame = 0
  let last = -Infinity
  let burstStarted: number | undefined
  let pending = false

  const drawable = () => !disposed && !document.hidden && width > 0 && height > 0

  /** Paint one frame: the octopus at its anchor, its bubbles, and the active hop offset. */
  function paint(now: number): void {
    last = now
    if (!drawable()) return
    ctx.clearRect(0, 0, width, height)
    const t = now / 1000
    const reduced = media.matches
    const size = Math.min(Math.min(width, height) * 0.2, 150)
    const cx = width * 0.8
    const headBottom = height * 0.72
    const cy = Math.min(headBottom, height - size * 0.7)
    const burst = burstStarted === undefined ? 0 : Math.min((now - burstStarted) / BURST_MS, 1)
    if (burst >= 1) burstStarted = undefined
    // The hop lifts the octopus once per burst; idle adds a slow bob.
    const hop = reduced ? 0 : Math.sin(burst * Math.PI) * size * 0.35
    const bob = reduced ? 0 : Math.sin(t * 0.9) * size * 0.05
    const anchorY = cy - hop + bob
    const swaySpeed = reduced ? 0 : 1.4 + burst * 3
    const swayAmp = size * (0.06 + burst * 0.08)
    const ink = getComputedStyle(canvas).color

    ctx.strokeStyle = ink
    ctx.fillStyle = ink
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(size * 0.07, 1)
    // Eight tentacles swaying under the head.
    for (let i = 0; i < 8; i += 1) {
      const fx = cx + (i / 7 - 0.5) * size * 0.86
      const sway = reduced ? 0 : Math.sin(t * swaySpeed + i * 0.8) * swayAmp
      ctx.beginPath()
      ctx.moveTo(fx, anchorY)
      ctx.quadraticCurveTo(fx + sway * 0.4, anchorY + size * 0.3, fx + sway, anchorY + size * 0.55)
      ctx.stroke()
    }
    // Head dome with a flat bottom where the tentacles attach.
    const r = size * 0.5
    ctx.beginPath()
    ctx.moveTo(cx - r, anchorY)
    ctx.bezierCurveTo(cx - r, anchorY - r * 1.7, cx + r, anchorY - r * 1.7, cx + r, anchorY)
    ctx.closePath()
    ctx.fill()
    // Eyes are punched out of the dome so any background shows through.
    ctx.globalCompositeOperation = 'destination-out'
    ctx.beginPath()
    ctx.arc(cx - r * 0.38, anchorY - r * 0.75, r * 0.17, 0, Math.PI * 2)
    ctx.arc(cx + r * 0.38, anchorY - r * 0.75, r * 0.17, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
    // Bubbles rise above the octopus; the burst doubles their speed and opacity.
    const speed = reduced ? 0 : 1 + burst * 2
    for (const bubble of BUBBLES) {
      const cycle = reduced ? bubble.offset % 1 : (t * bubble.speed * speed + bubble.offset) % 1
      const by = anchorY - r * 1.8 - cycle * size * 2.2
      const bx = cx + (bubble.lane - 0.5) * size * 1.7
        + (reduced ? 0 : Math.sin(t * 1.3 + bubble.offset * 7) * size * 0.06)
      ctx.globalAlpha = (1 - cycle) * (0.45 + burst * 0.35)
      ctx.beginPath()
      ctx.arc(bx, by, Math.max(bubble.radius * size, 1), 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  /** Schedule the next paint, coalescing requests and throttling idle frames to ~30fps. */
  function schedule(now: number): void {
    if (disposed || media.matches) return
    const idle = burstStarted === undefined && now - last < 33
    if (!idle) paint(now)
    frame = requestAnimationFrame(schedule)
  }

  const observer = new ResizeObserver((entries) => {
    const entry = entries[0]
    if (entry === undefined || disposed) return
    const dpr = window.devicePixelRatio || 1
    width = canvas.clientWidth * dpr
    height = canvas.clientHeight * dpr
    canvas.width = Math.round(width)
    canvas.height = Math.round(height)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    width = canvas.clientWidth
    height = canvas.clientHeight
    paint(performance.now())
  })
  observer.observe(canvas)

  if (media.matches) {
    // Reduced motion keeps one static frame; size changes repaint it.
    paint(performance.now())
  } else {
    frame = requestAnimationFrame(schedule)
  }

  return {
    play(): void {
      if (disposed || media.matches || burstStarted !== undefined) return
      burstStarted = performance.now()
    },
    redraw(): void {
      if (disposed || pending) return
      pending = true
      requestAnimationFrame((now) => { pending = false; paint(now) })
    },
    dispose(): void {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
    },
  }
}

/**
 * Classify a click that bubbled to the frame. React bubbles portaled overlays through their React parent, so a
 * target outside the frame's DOM subtree is excluded. A click that ends a text selection made inside the frame is
 * not a blank click; a selection elsewhere in the document does not block playback.
 * @param event - the click observed on the frame.
 * @returns whether the click is a primary click on blank home space.
 */
function isBlankClick(event: MouseEvent<HTMLDivElement>): boolean {
  // React reports element targets; text-node targets resolve to their parent element.
  const target = event.target as Element
  const frame = event.currentTarget
  const selection = window.getSelection()
  return event.button === 0
    && frame.contains(target)
    && target.closest(CONTROLS) === null
    && !(selection !== null && !selection.isCollapsed && frame.contains(selection.anchorNode))
}

/** Frame owner state, the theme standard prop, and the wrapped content. */
export type HeroOctopusProps = HeroFrameOwnerProps & Pick<GlobalStandardProps, 'useTheme'> & { children: ReactNode }

/**
 * Wrap the Conversation scroll body; while the home is shown, paint the octopus canvas below the Conversation
 * content. The canvas takes its ink from its computed color, so a theme switch repaints it.
 * @param props - the home state, the theme hook, and the wrapped scroll body.
 * @returns a layout-neutral frame around the children.
 */
export function HeroOctopus({ hero, useTheme, children }: HeroOctopusProps): ReactNode {
  const octopus = useRef<HeroOctopusHandle | undefined>(undefined)
  // A new `active` object marks a theme switch or a token override layer change.
  const palette = useTheme(theme => theme.active)
  const canvasRef = useCallback((canvas: HTMLCanvasElement | null) => {
    octopus.current?.dispose()
    octopus.current = canvas === null ? undefined : attachHeroOctopus(canvas)
  }, [])
  useEffect(() => { octopus.current?.redraw() }, [palette])
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (octopus.current !== undefined && isBlankClick(event)) octopus.current.play()
  }
  return (
    <div className={css.layer} onClick={onClick}>
      {hero && <canvas ref={canvasRef} className={css.canvas} data-home-octopus="" aria-hidden="true" />}
      {children}
    </div>
  )
}
