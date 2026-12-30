<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode, InfoCell, InfoTopic } from '../../shared/types'
import AppIcon from './AppIcon.vue'
import InfoValue from './InfoValue.vue'
import { useTime } from './format'
import { ITEM_ICONS, SECTION_ICONS } from './icons'
import { usePolling } from './polling'

const props = defineProps<{ device: Device; topic: InfoTopic; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode] }>()
const { t } = useI18n()
const time = useTime()
const { data, error } = usePolling(
  () => window.ilo.info(props.device.id, props.topic), () => props.blocked, (code) => emit('auth', code))

/** Colours a row by its worst reported state. */
function mark(row: InfoCell[]): string | undefined {
  const states = row.filter((c) => c.group === 'state').map((c) => c.value ?? '')
  if (states.some((s) => /^(Failed|Critical)/.test(s))) return 'Critical'
  return states.some((s) => /^(Degraded|Warning|NonRecoverable)/.test(s)) ? 'Warning' : undefined
}
</script>

<template>
  <p v-if="error && !blocked" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
  <p v-if="error && data" class="notice">{{ t('overview.stale') }}</p>
  <div v-if="data" :class="{ stale: error }">
    <template v-for="(s, index) in data.sections" :key="index">
      <h3><AppIcon :name="SECTION_ICONS[s.title] ?? 'list'" />{{ s.number ? `${t(`section.${s.title}`)} ${s.number}` : t(`section.${s.title}`) }}</h3>
      <dl v-if="s.facts" class="card">
        <template v-for="f in s.facts" :key="f.key">
          <dt><AppIcon :name="ITEM_ICONS[f.key] ?? 'list'" />{{ t(`info.${f.key}`) }}</dt><dd :data-health="mark([f.value])"><InfoValue :cell="f.value" /></dd>
        </template>
      </dl>
      <table v-else-if="s.rows?.length">
        <thead><tr><th v-for="c in s.columns" :key="c"><span class="named"><AppIcon :name="ITEM_ICONS[c] ?? 'list'" />{{ t(`info.${c}`) }}</span></th></tr></thead>
        <tbody>
          <tr v-for="(row, r) in s.rows" :key="r" :data-health="mark(row)">
            <td v-for="(c, i) in row" :key="i"><InfoValue :cell="c" /></td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted">{{ t('hardware.none') }}</p>
      <p v-if="s.note" class="muted">{{ t(`infoNote.${s.note}`) }}</p>
    </template>
    <p class="muted">{{ t('overview.collectedAt', { time: time(data.collectedAt) }) }}</p>
  </div>
</template>
