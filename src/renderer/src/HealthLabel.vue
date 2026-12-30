<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { useKnown } from './format'
import { stateIcon } from './icons'

/** A state in words with its icon, so it never depends on colour alone. */
defineProps<{ group: 'health' | 'severity' | 'state' | 'dimm'; value: string | null }>()
const known = useKnown()
</script>

<template>
  <strong class="health" :data-state="stateIcon(value)"><AppIcon v-if="stateIcon(value)" :name="stateIcon(value)!" />{{ known(group, value) }}</strong>
</template>
