<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode } from '../../shared/types'
import AppIcon from './AppIcon.vue'
import HealthLabel from './HealthLabel.vue'
import Thermometer from './Thermometer.vue'
import TemperatureMap from './TemperatureMap.vue'
import { useKnown, useTime } from './format'
import { usePolling } from './polling'

const props = defineProps<{ device: Device; part: 'fans' | 'temperatures' | 'power' | 'memory'; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode] }>()
const { t } = useI18n()
const known = useKnown()
const time = useTime()
const { data, error } = usePolling(
  () => window.ilo.hardware(props.device.id), () => props.blocked, (code) => emit('auth', code))
const degrees = (value: number | null): string => (value === null ? t('common.unknown') : `${value} °C`)
</script>

<template>
  <p v-if="error && !blocked" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
  <p v-if="error && data" class="notice">{{ t('overview.stale') }}</p>
  <div v-if="data" :class="{ stale: error }">
    <template v-if="part === 'temperatures'">
      <TemperatureMap :temperatures="data.temperatures" />
      <p v-if="!data.temperatures.length" class="muted">{{ t('hardware.none') }}</p>
      <ul v-else class="sensors">
        <li v-for="s in data.temperatures" :key="s.name" class="card sensor" :data-health="s.health">
          <Thermometer :celsius="s.celsius" :limit="s.critical" />
          <div>
            <span>{{ s.name }}</span>
            <strong class="reading">{{ s.celsius }} °C</strong>
            <HealthLabel group="health" :value="s.health" />
            <small class="named"><AppIcon name="pin" />{{ known('place', s.place) }}</small>
            <small class="named"><AppIcon name="warning" />{{ t('hardware.critical') }} {{ degrees(s.critical) }}</small>
            <small class="named"><AppIcon name="force_off" />{{ t('hardware.fatal') }} {{ degrees(s.fatal) }}</small>
          </div>
        </li>
      </ul>
    </template>
    <template v-if="part === 'fans'">
      <p v-if="!data.fans.length" class="muted">{{ t('hardware.none') }}</p>
      <ul v-else class="sensors">
        <li v-for="f in data.fans" :key="f.name" class="card sensor" :data-health="f.health">
          <AppIcon class="big" :class="{ spin: f.percent }" name="fan" />
          <div>
            <span>{{ f.name }}</span>
            <strong class="reading">{{ f.percent === null ? t('common.unknown') : `${f.percent} %` }}</strong>
            <span v-if="f.percent !== null" class="meter" aria-hidden="true"><i :style="{ width: `${Math.min(100, f.percent)}%` }" /></span>
            <HealthLabel group="health" :value="f.health" />
          </div>
        </li>
      </ul>
    </template>
    <template v-if="part === 'power'">
      <p v-if="!data.powerSupplies.length" class="muted">{{ t('hardware.none') }}</p>
      <ul v-else class="sensors">
        <li v-for="p in data.powerSupplies" :key="p.name" class="card sensor" :data-health="p.health">
          <AppIcon class="big" name="bolt" />
          <div><span>{{ p.name }}</span><HealthLabel group="health" :value="p.health" /></div>
        </li>
      </ul>
    </template>
    <template v-if="part === 'memory'">
      <h3><AppIcon name="memory" />{{ t('hardware.memory') }}</h3>
      <p v-if="!data.memory.length" class="muted">{{ t('hardware.none') }}</p>
      <table v-else>
        <thead><tr>
          <th><span class="named"><AppIcon name="slot" />{{ t('hardware.slot') }}</span></th><th class="num"><span class="named"><AppIcon name="memory" />{{ t('hardware.size') }}</span></th><th><span class="named"><AppIcon name="list" />{{ t('hardware.type') }}</span></th><th><span class="named"><AppIcon name="healthy" />{{ t('hardware.status') }}</span></th>
        </tr></thead>
        <tbody>
          <tr v-for="m in data.memory" :key="m.slot">
            <td><span class="named"><AppIcon name="memory" />{{ m.slot }}</span></td><td class="num">{{ m.sizeGiB === null ? t('common.unknown') : `${m.sizeGiB} GiB` }}</td>
            <td>{{ m.type ?? t('common.unknown') }}<template v-if="m.mhz"> · {{ m.mhz }} MHz</template></td>
            <td><HealthLabel group="dimm" :value="m.status" /></td>
          </tr>
        </tbody>
      </table>
    </template>
    <p class="muted">{{ t('overview.collectedAt', { time: time(data.collectedAt) }) }}</p>
  </div>
</template>
