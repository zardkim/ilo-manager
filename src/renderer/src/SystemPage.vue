<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode } from '../../shared/types'
import AppIcon from './AppIcon.vue'
import HardwareTab from './HardwareTab.vue'
import InfoTab from './InfoTab.vue'
import { SYSTEM_TAB_ICONS } from './icons'

defineProps<{ device: Device; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode] }>()
const { t } = useI18n()
const TABS = [
  'summary', 'fans', 'temperatures', 'power', 'processors', 'memory', 'network', 'devices', 'storage', 'firmware', 'software'
] as const
const tab = ref<(typeof TABS)[number]>('summary')
</script>

<template>
  <nav class="tabs" :aria-label="t('tabs.system')">
    <button v-for="name in TABS" :key="name" v-tip="t(`systemTip.${name}`)" :aria-current="tab === name ? 'page' : undefined" @click="tab = name"><AppIcon :name="SYSTEM_TAB_ICONS[name]" />{{ t(`systemTab.${name}`) }}</button>
  </nav>
  <HardwareTab
    v-if="tab === 'fans' || tab === 'temperatures' || tab === 'power' || tab === 'memory'"
    :key="tab" :device="device" :part="tab" :blocked="blocked" @auth="emit('auth', $event)"
  />
  <InfoTab
    v-if="tab !== 'fans' && tab !== 'temperatures' && tab !== 'power'"
    :key="`info-${tab}`" :device="device" :topic="tab" :blocked="blocked" @auth="emit('auth', $event)"
  />
</template>
