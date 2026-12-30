<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { toCsv } from '../../shared/csv'
import type { Device, ErrorCode, IloEvent, LogName } from '../../shared/types'
import AppIcon, { type IconName } from './AppIcon.vue'
import HealthLabel from './HealthLabel.vue'
import { useKnown, useTime } from './format'
import { usePolling } from './polling'

const props = defineProps<{ device: Device; log: LogName; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode] }>()
const { t } = useI18n()
const known = useKnown()
const time = useTime()
const { data, error } = usePolling(
  () => window.ilo.events(props.device.id, props.log, true), () => props.blocked, (code) => emit('auth', code))

const severity = ref('')
const days = ref(0)
const keyword = ref('')
const saveError = ref<ErrorCode | null>(null)
const saved = ref(false)
const clearing = ref(false)
const clearBusy = ref(false)
const typedName = ref('')
const kind = ref('')

const KIND_ICONS: Record<string, IconName> = { 10: 'diagnostics', 32: 'chip', 33: 'tools' }
const kindOf = (e: IloEvent): string => (e.kind === null ? '' : String(e.kind))
const kinds = computed(() => [...new Set((data.value?.events ?? []).map(kindOf).filter(Boolean))].sort((a, b) => Number(a) - Number(b)))

const shown = computed(() => {
  const since = days.value ? Date.now() - days.value * 86_400_000 : 0
  const words = keyword.value.trim().toLowerCase()
  return (data.value?.events ?? []).filter((e) =>
    (!severity.value || e.severity === severity.value) &&
    (!kind.value || kindOf(e) === kind.value) &&
    (!since || Date.parse(e.updated ?? e.created ?? '') >= since) &&
    (!words || e.message.toLowerCase().includes(words)))
})

async function save(): Promise<void> {
  saveError.value = null
  saved.value = false
  const header = ['number', 'severity', 'kind', 'time', 'updated', 'count_', 'message'].map((k) => t(`events.${k}`))
  const rows = shown.value.map((e) => [
    String(e.number), known('severity', e.severity), known('kind', kindOf(e)), e.created ?? '', e.updated ?? '', String(e.count ?? ''), e.message
  ])
  const result = await window.ilo.saveCsv(`${props.device.name}-${props.log}`, toCsv([header, ...rows]))
  if (result.ok) saved.value = result.data
  else saveError.value = result.code
}

async function clear(): Promise<void> {
  clearBusy.value = true
  saveError.value = null
  const result = await window.ilo.clearLog(props.device.id, props.log, typedName.value)
  clearBusy.value = false
  clearing.value = false
  if (result.ok) data.value = result.data
  else saveError.value = result.code
}

// Show what this PC already has while the slower device read is running.
onMounted(async () => {
  const stored = await window.ilo.events(props.device.id, props.log, false)
  if (stored.ok && !data.value && stored.data.collectedAt) data.value = stored.data
})
</script>

<template>
  <p v-if="error && !blocked" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
  <p v-if="error && data" class="notice">{{ t('overview.stale') }}</p>
  <div class="filters top">
    <select v-model="severity" :aria-label="t('events.severity')">
      <option value="">{{ t('events.allSeverities') }}</option>
      <option v-for="s in ['Critical', 'Warning', 'OK']" :key="s" :value="s">{{ known('severity', s) }}</option>
    </select>
    <select v-if="kinds.length" v-model="kind" :aria-label="t('events.kind')">
      <option value="">{{ t('events.allKinds') }}</option>
      <option v-for="k in kinds" :key="k" :value="k">{{ known('kind', k) }}</option>
    </select>
    <select v-model.number="days" :aria-label="t('events.period')">
      <option :value="0">{{ t('events.allTime') }}</option>
      <option :value="1">{{ t('events.day') }}</option>
      <option :value="7">{{ t('events.week') }}</option>
      <option :value="30">{{ t('events.month') }}</option>
    </select>
    <input v-model="keyword" type="search" :placeholder="t('events.search')" :aria-label="t('events.search')" />
    <button v-tip="t('tip.csv')" class="with-icon" :disabled="!shown.length" @click="save"><AppIcon name="download" />{{ t('events.export') }}</button>
    <button v-if="!blocked" v-tip="t('tip.clearLog')" class="danger with-icon" @click="clearing = true; typedName = ''"><AppIcon name="remove" />{{ t('events.clear') }}</button>
  </div>
  <form v-if="clearing" class="card" role="alertdialog" :aria-label="t('events.clear')" @submit.prevent="clear">
    <p class="alert">{{ t('events.clearConfirm') }}</p>
    <label>{{ t('control.typeName', { name: device.name }) }}<input v-model="typedName" autocomplete="off" /></label>
    <div class="actions">
      <button type="button" @click="clearing = false">{{ t('common.cancel') }}</button>
      <button class="danger with-icon" :disabled="clearBusy || typedName !== device.name"><AppIcon name="remove" />{{ t('events.clear') }}</button>
    </div>
  </form>
  <p v-if="saveError" class="alert" role="alert">{{ t(`error.${saveError}`) }}</p>
  <p v-if="saved" role="status">{{ t('events.saved') }}</p>
  <template v-if="data">
    <table v-if="shown.length">
      <thead><tr>
        <th class="nowrap"><span class="named"><AppIcon name="healthy" />{{ t('events.severity') }}</span></th><th v-if="kinds.length"><span class="named"><AppIcon name="list" />{{ t('events.kind') }}</span></th><th><span class="named"><AppIcon name="clock" />{{ t('events.updated') }}</span></th>
        <th class="num nowrap"><span class="named"><AppIcon name="count" />{{ t('events.count_') }}</span></th><th><span class="named"><AppIcon name="note" />{{ t('events.message') }}</span></th></tr></thead>
      <tbody>
        <tr v-for="e in shown" :key="e.number" :data-health="e.severity">
          <td class="nowrap"><HealthLabel group="severity" :value="e.severity" /></td><td v-if="kinds.length" class="nowrap"><span class="named"><AppIcon :name="KIND_ICONS[kindOf(e)] ?? 'list'" />{{ known('kind', kindOf(e)) }}</span></td>
          <td class="nowrap">
            {{ time(e.updated ?? e.created) }}
            <template v-if="e.updated && e.created && e.updated !== e.created"><br /><small>{{ t('events.time') }}: {{ time(e.created) }}</small></template>
          </td><td class="num">{{ e.count ?? t('common.unknown') }}</td>
          <td lang="en">{{ e.message }}</td>
        </tr>
      </tbody>
    </table>
    <p v-else>{{ t('events.empty') }}</p>
    <p class="muted">
      {{ t('events.count', { shown: shown.length, total: data.events.length }) }} ·
      {{ t('overview.collectedAt', { time: time(data.collectedAt) }) }}<br />{{ t('events.original') }}
    </p>
  </template>
</template>
