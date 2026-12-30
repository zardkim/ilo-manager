<script setup lang="ts">
import { computed, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Hardware } from '../../shared/types'
import AppIcon from './AppIcon.vue'
import { useKnown } from './format'
import { COOL, estimate, GRID, heatColor, HOT, project, type HeatSensor } from './heat'

const props = defineProps<{ temperatures: Hardware['temperatures'] }>()
const { t } = useI18n()
const known = useKnown()
const view = reactive({ solid: true, back: false })

type Placed = Hardware['temperatures'][number] & HeatSensor
const sensors = computed(() => props.temperatures.filter((s): s is Placed => s.x !== null && s.y !== null))
const heights = computed(() => Array.from({ length: GRID + 1 }, (_, x) =>
  Array.from({ length: GRID + 1 }, (_, y) => estimate(sensors.value, x, y))))

/** Far cells first, so that nearer ones cover them. */
const cells = computed(() => {
  const found = []
  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      const corners = ([[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]] as const).map(([a, b]) => [a, b, heights.value[a]![b]!] as const)
      found.push({
        key: `${x}-${y}`,
        far: view.back ? -y : y,
        points: corners.map((c) => project(view, ...c).map((n) => n.toFixed(1)).join()).join(' '),
        color: heatColor(corners.reduce((sum, c) => sum + c[2], 0) / 4)
      })
    }
  }
  return found.sort((a, b) => b.far - a.far)
})
const marks = computed(() => sensors.value.map((s) => {
  const [x, y] = project(view, s.x, s.y, s.celsius)
  return { ...s, at: `translate(${x} ${y})`, text: `${s.name} · ${s.celsius} °C · ${known('health', s.health)}` }
}))
const scale = [0, 1, 2, 3, 4].map((i) => COOL + ((HOT - COOL) * i) / 4)
const gradient = `linear-gradient(to right, ${scale.map(heatColor).join()})`
</script>

<template>
  <figure v-if="sensors.length > 1" class="card heatmap">
    <figcaption>
      <h3><AppIcon name="thermometer" />{{ t('heat.title') }}</h3>
      <div class="controls">
        <label class="check"><input v-model="view.solid" type="checkbox" />{{ t('heat.solid') }}</label>
        <label class="check"><input v-model="view.back" type="radio" name="side" :value="false" />{{ t('heat.frontView') }}</label>
        <label class="check"><input v-model="view.back" type="radio" name="side" :value="true" />{{ t('heat.backView') }}</label>
      </div>
    </figcaption>
    <svg viewBox="0 -30 560 505" role="group" :aria-label="t('heat.title')">
      <polygon v-for="c in cells" :key="c.key" class="cell" :points="c.points" :fill="c.color" />
      <g v-for="m in marks" :key="m.name" v-tip="m.text" class="mark" :data-health="m.health" :transform="m.at" tabindex="0" role="img" :aria-label="m.text">
        <circle class="hit" r="16" /><circle class="ripple" r="6" /><circle class="dot" r="6" /><text y="-11">{{ m.celsius }}°</text>
      </g>
      <text class="side" :x="view.solid ? 345 : 280" y="466">{{ t(view.back ? 'heat.back' : 'heat.front') }}</text>
    </svg>
    <div class="scale"><span>≤ {{ COOL }} °C</span><i :style="{ background: gradient }" /><span>≥ {{ HOT }} °C</span></div>
    <p class="muted">{{ t('heat.note') }}</p>
  </figure>
</template>
