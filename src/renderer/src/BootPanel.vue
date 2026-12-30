<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BootStatus, Device, ErrorCode, Result } from '../../shared/types'
import AppIcon, { type IconName } from './AppIcon.vue'
import { useKnown } from './format'
import { useRefresh } from './polling'

const props = defineProps<{ device: Device }>()
const { t } = useI18n()
const known = useKnown()
const ICONS: Record<string, IconName> = {
  None: 'server', Usb: 'usb', Cd: 'media', Floppy: 'floppy', Hdd: 'disk', Pxe: 'network', BiosSetup: 'system', Utilities: 'tools'
}
const status = ref<BootStatus | null>(null)
const chosen = ref<string | null>(null)
const busy = ref(false)
const saved = ref(false)
const error = ref<ErrorCode | null>(null)
const selected = computed(() => chosen.value ?? status.value?.target)

async function run(action: () => Promise<Result<BootStatus>>): Promise<boolean> {
  busy.value = true
  error.value = null
  const result = await action()
  busy.value = false
  if (result.ok) {
    status.value = result.data
    chosen.value = null
  } else error.value = result.code
  return result.ok
}
async function apply(): Promise<void> {
  const target = chosen.value
  if (!target) return
  saved.value = await run(() => window.ilo.setBoot(props.device.id, target))
}
function choose(target: string): void {
  chosen.value = target === status.value?.target ? null : target
  saved.value = false
}
const load = (): Promise<boolean> => run(() => window.ilo.boot(props.device.id))
useRefresh(load, busy)
onMounted(load)
</script>

<template>
  <h3><AppIcon name="usb" />{{ t('boot.title') }}</h3>
  <div class="card">
    <p class="muted first">{{ t('boot.help') }}</p>
    <p v-if="error" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
    <template v-if="status">
      <div class="choices" role="group" :aria-label="t('boot.title')">
        <button
          v-for="b in status.supported" :key="b" v-tip="known('bootTip', b)" class="choice" type="button"
          :aria-pressed="selected === b" :disabled="busy" @click="choose(b)"
        ><AppIcon class="medium" :name="ICONS[b] ?? 'server'" />{{ known('boot', b) }}</button>
      </div>
      <div class="actions">
        <button class="primary" :disabled="busy || !chosen" @click="apply">{{ t('boot.apply') }}</button>
      </div>
      <p v-if="saved" role="status">{{ status.target === 'None' ? t('boot.cleared') : t('boot.saved', { target: known('boot', status.target) }) }}</p>
    </template>
    <p v-else-if="busy" class="muted">{{ t('app.loading') }}</p>
  </div>
</template>
