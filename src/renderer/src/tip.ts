import type { ObjectDirective } from 'vue'

const DELAY_MS = 350
const GAP = 8
type Host = HTMLElement & { tipText?: string; tipStop?: AbortController }

let bubble: HTMLElement | undefined
let owner: Host | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function hide(): void {
  clearTimeout(timer)
  owner?.removeAttribute('aria-describedby')
  owner = undefined
  if (bubble) bubble.hidden = true
}

function show(host: Host): void {
  hide()
  if (!host.tipText || !host.isConnected) return
  if (!bubble) {
    bubble = document.createElement('div')
    bubble.id = 'tip'
    bubble.className = 'tip'
    bubble.setAttribute('role', 'tooltip')
    document.body.append(bubble)
  }
  owner = host
  bubble.textContent = host.tipText
  bubble.hidden = false
  host.setAttribute('aria-describedby', 'tip')
  const at = host.getBoundingClientRect()
  const { width, height } = bubble.getBoundingClientRect()
  // Beside the sidebar, otherwise below its host, or above when there is no room.
  const side = host.closest('aside') !== null
  const left = side ? at.right + GAP : at.left + at.width / 2 - width / 2
  const below = at.bottom + GAP
  const top = side ? at.top + at.height / 2 - height / 2 : below + height > innerHeight ? at.top - height - GAP : below
  bubble.style.left = `${Math.max(GAP, Math.min(left, innerWidth - width - GAP))}px`
  bubble.style.top = `${Math.max(GAP, Math.min(top, innerHeight - height - GAP))}px`
}

addEventListener('keydown', (e) => { if (e.key === 'Escape') hide() })
addEventListener('scroll', hide, true)

/** v-tip="text": one shared tooltip, on hover and on keyboard focus. */
export const tip: ObjectDirective<Host, string> = {
  mounted(host, { value }) {
    host.tipText = value
    host.tipStop = new AbortController()
    const { signal } = host.tipStop
    host.addEventListener('mouseenter', () => {
      clearTimeout(timer)
      timer = setTimeout(() => show(host), DELAY_MS)
    }, { signal })
    host.addEventListener('focusin', (e) => { if ((e.target as Element).matches(':focus-visible')) show(host) }, { signal })
    for (const type of ['mouseleave', 'focusout', 'click']) host.addEventListener(type, hide, { signal })
  },
  updated(host, { value }) {
    host.tipText = value
    if (owner === host && bubble) bubble.textContent = value
  },
  beforeUnmount(host) {
    host.tipStop?.abort()
    if (owner === host) hide()
  }
}
