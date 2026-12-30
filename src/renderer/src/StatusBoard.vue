<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode, Overview } from '../../shared/types'
import AppIcon from './AppIcon.vue'
import ServerPicture from './ServerPicture.vue'
import Thermometer from './Thermometer.vue'
import { useKnown } from './format'
import { usePolling } from './polling'

const props = defineProps<{ device: Device; overview: Overview; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode] }>()
const { t } = useI18n()
const known = useKnown()
const { data, error } = usePolling(
  () => window.ilo.hardware(props.device.id), () => props.blocked, (code) => emit('auth', code), 60_000)

const PLACES = ['Intake', 'CPU', 'Exhaust']
const main = computed(() => {
  const all = data.value?.temperatures ?? []
  const picked = PLACES.flatMap((place) => all.find((s) => s.place === place) ?? [])
  return picked.length ? picked : all.slice(0, 3)
})
const healthIcon = computed(() => (props.overview.health === 'OK' ? 'healthy' : 'alert'))
const running = computed(() => props.overview.power === 'On')
</script>

<template>
  <div class="board">
    <div v-tip="t('tip.boardPower')" class="card picture">
      <ServerPicture :power="overview.power" :label="`${t('overview.power')}: ${known('power', overview.power)}`" />
      <span class="muted">{{ t('overview.power') }}</span><strong>{{ known('power', overview.power) }}</strong>
    </div>
    <div v-tip="t('tip.boardHealth')" class="card picture" :data-health="overview.health">
      <AppIcon class="big" :name="healthIcon" />
      <span class="muted">{{ t('overview.health') }}</span><strong>{{ known('health', overview.health) }}</strong>
    </div>
    <div v-for="f in data?.fans.slice(0, 1)" :key="f.name" v-tip="t('tip.boardFan')" class="card picture" :data-health="f.health" :class="{ stale: error }">
      <AppIcon class="big" :class="{ spin: running && f.percent }" name="fan" />
      <span class="muted">{{ f.name }} · {{ known('health', f.health) }}</span>
      <strong>{{ f.percent === null ? t('common.unknown') : `${f.percent} %` }}</strong>
    </div>
    <div v-if="main.length" class="card heat" :class="{ stale: error }">
      <div
        v-for="s in main" :key="s.name" class="picture" :data-health="s.health"
        v-tip="s.critical ? t('tip.boardTemperature', { name: s.name, limit: s.critical }) : s.name"
      >
        <Thermometer :celsius="s.celsius" :limit="s.critical" />
        <span class="muted">{{ known('place', s.place ?? s.name) }} · {{ known('health', s.health) }}</span>
        <strong>{{ s.celsius }} °C</strong>
        <small v-if="s.critical">{{ t('hardware.critical') }} {{ s.critical }} °C</small>
      </div>
    </div>
  </div>
  <p v-if="error && data" class="notice">{{ t('overview.stale') }}</p>
</template>
