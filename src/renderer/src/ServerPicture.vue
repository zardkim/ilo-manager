<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ power: string | null; label: string }>()
const state = computed(() => (props.power === 'On' ? 'on' : props.power === 'Off' ? 'off' : 'unknown'))
</script>

<template>
  <svg class="server" :class="state" viewBox="0 0 160 170" role="img" :aria-label="label">
    <ellipse class="ground" cx="80" cy="160" rx="66" ry="6" />
    <rect class="body" x="20" y="10" width="120" height="146" rx="8" />
    <rect class="bay" x="30" y="20" width="100" height="16" rx="3" />
    <path class="line" d="M38 28h44" />
    <rect class="door" x="30" y="44" width="100" height="90" rx="4" />
    <g class="mesh"><path v-for="n in 9" :key="n" :d="`M38 ${44 + n * 9}h84`" /></g>
    <rect class="light" x="30" y="142" width="100" height="5" rx="2.5" />
    <g class="badge">
      <circle cx="80" cy="89" r="23" />
      <path v-if="state !== 'unknown'" d="M80 76v12M71.500 81a12 12 0 1 0 17 0" />
      <path v-else d="M75 84a5 5 0 1 1 7 4.500c-1.500.6-2 1.700-2 3.500M80 98v.01" />
    </g>
  </svg>
</template>
