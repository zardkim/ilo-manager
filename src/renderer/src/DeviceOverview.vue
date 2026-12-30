<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowReactive } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode, Overview } from '../../shared/types'
import BootPage from './BootPage.vue'
import ConsoleTab from './ConsoleTab.vue'
import AppIcon from './AppIcon.vue'
import EventsTab from './EventsTab.vue'
import InfoTab from './InfoTab.vue'
import MediaTab from './MediaTab.vue'
import PowerTab from './PowerTab.vue'
import StatusBoard from './StatusBoard.vue'
import SystemPage from './SystemPage.vue'
import type { Page } from './pages'
import { useTime } from './format'
import { ITEM_ICONS } from './icons'
import { SOURCES, type Source } from './polling'

const props = defineProps<{ device: Device; page: Page }>()
const emit = defineEmits<{ removed: []; open: [page: Page] }>()
const { t } = useI18n()
const time = useTime()
const data = ref<Overview | null>(null)
const error = ref<ErrorCode | null>(null)
const busy = ref(false)
const password = ref('')
const confirming = ref(false)

const askPassword = computed(() => error.value === 'password_required' || error.value === 'auth_failed')

const rows = computed(() => {
  const d = data.value
  if (!d) return []
  const cpu = d.cpuModel && d.cpuCount ? `${d.cpuModel} × ${d.cpuCount}` : d.cpuModel
  return [
    ['model', d.model], ['hostName', d.hostName], ['cpu', cpu],
    ['memory', d.memoryGiB === null ? null : `${d.memoryGiB} GiB`],
    ['bios', d.bios], ['firmware', d.firmware], ['license', d.license]
  ] as [string, string | null][]
})

async function refresh(typed?: string): Promise<void> {
  if (busy.value) return
  busy.value = true
  const result = await window.ilo.overview(props.device.id, typed)
  busy.value = false
  password.value = ''
  if (result.ok) {
    data.value = result.data
    error.value = null
  } else {
    error.value = result.code
  }
}

// The parts of the open page add themselves here; the overview values belong to two pages.
const sources = shallowReactive(new Set<Source>())
provide(SOURCES, sources)
const usesOverview = computed(() => props.page === 'overview' || props.page === 'power')
const canRefresh = computed(() => !askPassword.value && (usesOverview.value || sources.size > 0))
const loading = computed(() => (usesOverview.value && busy.value) || [...sources].some((s) => s.busy.value))
function refreshPage(): void {
  if (usesOverview.value) void refresh()
  for (const source of sources) void source.refresh()
}

async function remove(): Promise<void> {
  const result = await window.ilo.removeDevice(props.device.id)
  if (result.ok) emit('removed')
  else error.value = result.code
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void refresh()
  timer = setInterval(() => { if (!askPassword.value) void refresh() }, 60_000)
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <section>
    <header class="bar">
      <div><h2><AppIcon :name="page" />{{ t(`tabs.${page}`) }}</h2><span class="muted">{{ device.name }} · {{ device.host }} · {{ device.username }}</span></div>
      <div class="actions">
        <button v-if="canRefresh" v-tip="t('tip.refresh')" class="with-icon" :disabled="loading" @click="refreshPage"><AppIcon name="update" />{{ loading ? t('app.loading') : t('common.refresh') }}</button>
        <button v-if="page === 'overview'" v-tip="t('tip.remove')" class="danger with-icon" @click="confirming = true"><AppIcon name="remove" />{{ t('devices.remove') }}</button>
      </div>
    </header>
    <div v-if="confirming && page === 'overview'" class="card" role="alertdialog" :aria-label="t('devices.remove')">
      <p>{{ t('devices.removeConfirm', { name: device.name }) }}</p>
      <div class="actions">
        <button class="danger with-icon" @click="remove"><AppIcon name="remove" />{{ t('common.delete') }}</button>
        <button @click="confirming = false">{{ t('common.cancel') }}</button>
      </div>
    </div>
    <p v-if="error" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
    <form v-if="askPassword" class="card narrow" @submit.prevent="refresh(password)">
      <label>{{ t('overview.passwordNeeded', { user: device.username }) }}
        <input v-model="password" type="password" required maxlength="200" autocomplete="off" />
      </label>
      <button class="primary" :disabled="busy">{{ t('common.connect') }}</button>
    </form>
    <SystemPage v-if="page === 'system'" :device="device" :blocked="askPassword" @auth="error = $event" />
    <EventsTab v-else-if="page === 'events' || page === 'ilolog'" :key="page" :log="page === 'events' ? 'IML' : 'IEL'" :device="device" :blocked="askPassword" @auth="error = $event" />
    <PowerTab v-else-if="page === 'power'" :device="device" :power="error ? null : (data?.power ?? null)" @changed="refresh()" />
    <BootPage v-else-if="page === 'boot'" :key="String(askPassword)" :device="device" :blocked="askPassword" @auth="error = $event" @power="emit('open', 'power')" />
    <InfoTab v-else-if="page === 'diagnostics'" key="diagnostics" :device="device" topic="diagnostics" :blocked="askPassword" @auth="error = $event" />
    <InfoTab v-else-if="page === 'network'" key="port" :device="device" topic="port" :blocked="askPassword" @auth="error = $event" />
    <MediaTab v-else-if="page === 'media'" :device="device" :blocked="askPassword" @auth="error = $event" @power="emit('open', 'power')" />
    <ConsoleTab v-else-if="page === 'console'" :device="device" :blocked="askPassword" @auth="error = $event" />
    <template v-else-if="data">
      <p v-if="error" class="notice">{{ t('overview.stale') }}</p>
      <p v-if="data.firmwareAdvice === 'vulnerable' || data.firmwareAdvice === 'update_recommended'" class="notice">
        {{ t(`advice.${data.firmwareAdvice}`) }}
      </p>
      <StatusBoard :class="{ stale: error }" :device="device" :overview="data" :blocked="askPassword" @auth="error = $event" />
      <dl class="card" :class="{ stale: error }">
        <template v-for="[key, value] in rows" :key="key">
          <dt><AppIcon :name="ITEM_ICONS[key] ?? 'list'" />{{ t(`overview.${key}`) }}</dt><dd>{{ value ?? t('common.unknown') }}</dd>
        </template>
      </dl>
      <p class="muted">{{ t('overview.collectedAt', { time: time(data.collectedAt) }) }} · {{ t('overview.auto') }}</p>
      <InfoTab key="overview" :device="device" topic="overview" :blocked="askPassword" @auth="error = $event" />
    </template>
    <p v-else-if="busy" class="muted">{{ t('app.loading') }}</p>
  </section>
</template>
