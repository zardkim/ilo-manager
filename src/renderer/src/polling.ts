import { inject, onMounted, onUnmounted, ref, watch, type InjectionKey, type Ref } from 'vue'
import type { ErrorCode, Result } from '../../shared/types'

const FIVE_MINUTES = 300_000

export interface Source { refresh: () => unknown; busy: Ref<boolean> }
/** What the refresh button at the top of a page reloads. */
export const SOURCES: InjectionKey<Set<Source>> = Symbol('sources')

/** Lets the refresh button of the page reload this part while it is shown. */
export function useRefresh(refresh: () => unknown, busy: Ref<boolean>): void {
  const sources = inject(SOURCES, null)
  const source = { refresh, busy }
  onMounted(() => sources?.add(source))
  onUnmounted(() => sources?.delete(source))
}

/** Loads now and every five minutes by default; keeps the last good value on failure. */
export function usePolling<T>(
  load: () => Promise<Result<T>>,
  blocked: () => boolean,
  onAuth: (code: ErrorCode) => void,
  every = FIVE_MINUTES
): { data: Ref<T | null>; error: Ref<ErrorCode | null>; refresh: () => Promise<void> } {
  const data = ref(null) as Ref<T | null>
  const error = ref<ErrorCode | null>(null)
  const busy = ref(false)

  async function refresh(): Promise<void> {
    if (busy.value || blocked()) return
    busy.value = true
    const result = await load()
    busy.value = false
    error.value = result.ok ? null : result.code
    if (result.ok) data.value = result.data
    else if (result.code === 'auth_failed' || result.code === 'password_required') onAuth(result.code)
  }

  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    void refresh()
    timer = setInterval(() => void refresh(), every)
  })
  onUnmounted(() => clearInterval(timer))
  watch(blocked, (now) => { if (!now) void refresh() })
  useRefresh(refresh, busy)
  return { data, error, refresh }
}
