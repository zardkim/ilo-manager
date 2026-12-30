<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ celsius: number; limit: number | null }>()
/** Part of the way from 0 °C to iLO's limit; without a limit the tube stays empty. */
const ratio = computed(() => (props.limit ? Math.min(1, Math.max(0, props.celsius / props.limit)) : 0))
/** The glow beats faster near the limit. */
const motion = computed(() => ({ '--rise': `${-68 * ratio.value}px`, '--beat': `${3.6 - 2.4 * ratio.value}s` }))
</script>

<template>
  <svg class="thermometer" viewBox="0 0 40 110" aria-hidden="true" :style="motion">
    <circle class="fill glow" cx="20" cy="88" r="16" />
    <path class="track" d="M12 12a8 8 0 0 1 16 0v62a16 16 0 1 1-16 0z" />
    <rect class="fill column" x="15.500" width="9" rx="4.500" :style="{ y: `${78 - 68 * ratio}px`, height: `${68 * ratio + 6}px` }" />
    <circle class="fill" cx="20" cy="88" r="11" />
    <template v-if="limit"><circle v-for="i in 3" :key="i" class="bubble" :cx="17 + 1.500 * i" cy="82" r="1.300" :style="{ animationDelay: `${-i}s` }" /></template>
    <path v-if="limit" class="limit" d="M31 10h6" />
  </svg>
</template>
