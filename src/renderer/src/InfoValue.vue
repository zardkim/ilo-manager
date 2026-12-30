<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { InfoCell } from '../../shared/types'
import AppIcon from './AppIcon.vue'
import HealthLabel from './HealthLabel.vue'
import { SUBSYSTEM_ICONS } from './icons'
import { useKnown, useTime } from './format'

defineProps<{ cell: InfoCell }>()
const { t } = useI18n()
const known = useKnown()
const time = useTime()
</script>

<template>
  <template v-if="cell.value === null">{{ t('common.unknown') }}</template>
  <HealthLabel v-else-if="cell.group === 'state'" group="state" :value="cell.value" />
  <span v-else-if="cell.group" class="named"><AppIcon v-if="SUBSYSTEM_ICONS[cell.value]" :name="SUBSYSTEM_ICONS[cell.value]!" />{{ known(cell.group, cell.value) }}</span>
  <template v-else-if="cell.time">{{ time(cell.value) }}</template>
  <template v-else>{{ cell.value }}</template>
</template>
