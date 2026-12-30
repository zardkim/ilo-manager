<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode, MediaSlot, Result } from '../../shared/types'
import AppIcon, { type IconName } from './AppIcon.vue'
import BootPanel from './BootPanel.vue'
import { useRefresh } from './polling'

const props = defineProps<{ device: Device; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode]; power: [] }>()
const { t, te } = useI18n()
const current = ref<string[] | null>(null)
const order = ref<string[]>([])
const slots = ref<MediaSlot[]>([])
const busy = ref(false)
const saved = ref(false)
const error = ref<ErrorCode | null>(null)
const setupError = ref<ErrorCode | null>(null)
const changed = computed(() => order.value.join() !== current.value?.join())

const ICONS: Record<string, IconName> = { USB: 'usb', HDD: 'disk', CDROM: 'media', FLOPPY: 'floppy' }
const icon = (device: string): IconName => ICONS[device] ?? (device.startsWith('NETWORK') ? 'network' : 'server')
function label(device: string): string {
  const network = /^NETWORK(\d+)$/.exec(device)
  if (network) return t('bootOrder.NETWORK', { number: network[1]! })
  return te(`bootOrder.${device}`) ? t(`bootOrder.${device}`) : device
}
const inserted = (slot: MediaSlot): string =>
  slot.inserted ? slot.file?.name ?? slot.image ?? t('media.local') : t('media.none')

async function run(action: () => Promise<Result<string[]>>): Promise<boolean> {
  busy.value = true
  error.value = null
  saved.value = false
  const result = await action()
  busy.value = false
  if (result.ok) {
    current.value = result.data
    order.value = [...result.data]
  } else if (result.code === 'auth_failed' || result.code === 'password_required') emit('auth', result.code)
  else error.value = result.code
  return result.ok
}
function move(index: number, by: -1 | 1): void {
  const next = [...order.value]
  next.splice(index + by, 0, ...next.splice(index, 1))
  order.value = next
  saved.value = false
}
async function apply(): Promise<void> {
  saved.value = await run(() => window.ilo.setBootOrder(props.device.id, [...order.value]))
}
async function setup(): Promise<void> {
  setupError.value = null
  busy.value = true
  const result = await window.ilo.setBoot(props.device.id, 'BiosSetup')
  busy.value = false
  if (result.ok) emit('power')
  else setupError.value = result.code
}
async function load(): Promise<void> {
  if (props.blocked) return
  await run(() => window.ilo.bootOrder(props.device.id))
  const media = await window.ilo.media(props.device.id)
  if (media.ok) slots.value = media.data.slots
}
useRefresh(load, busy)
onMounted(load)
</script>

<template>
  <dl v-if="slots.length" class="card">
    <template v-for="s in slots" :key="s.kind">
      <dt><AppIcon :name="s.kind === 'cd' ? 'media' : 'floppy'" />{{ t(`media.${s.kind}`) }}</dt><dd>{{ inserted(s) }}</dd>
    </template>
  </dl>
  <h3><AppIcon name="boot" />{{ t('bootOrder.title') }}</h3>
  <div class="card">
    <p class="muted first">{{ t('bootOrder.help') }}</p>
    <p v-if="error" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
    <template v-if="current">
      <ol class="order">
        <li v-for="(d, i) in order" :key="d">
          <span class="rank">{{ i + 1 }}</span><AppIcon class="medium" :name="icon(d)" /><span>{{ label(d) }}</span>
          <button v-tip="t('bootOrder.up')" class="icon-only" :aria-label="`${label(d)}: ${t('bootOrder.up')}`" :disabled="busy || i === 0" @click="move(i, -1)"><AppIcon name="up" /></button>
          <button v-tip="t('bootOrder.down')" class="icon-only" :aria-label="`${label(d)}: ${t('bootOrder.down')}`" :disabled="busy || i === order.length - 1" @click="move(i, 1)"><AppIcon name="down" /></button>
        </li>
      </ol>
      <p v-if="changed" class="notice">{{ t('bootOrder.warning') }}</p>
      <div class="actions">
        <button class="primary" :disabled="busy || !changed" @click="apply">{{ t('boot.apply') }}</button>
        <button v-if="changed" :disabled="busy" @click="order = [...current]">{{ t('common.cancel') }}</button>
      </div>
      <p v-if="saved" role="status">{{ t('bootOrder.saved') }}</p>
    </template>
    <p v-else-if="busy" class="muted">{{ t('app.loading') }}</p>
  </div>
  <BootPanel :device="device" />
  <h3><AppIcon name="tools" />{{ t('bootOrder.more') }}</h3>
  <div class="card">
    <div class="actions first">
      <button v-tip="t('bootOrder.setupHelp')" class="with-icon" :disabled="busy || blocked" @click="setup"><AppIcon name="system" />{{ t('bootOrder.setup') }}</button>
      <button v-tip="t('bootOrder.restartHelp')" class="with-icon" @click="emit('power')"><AppIcon name="force_restart" />{{ t('bootOrder.restart') }}</button>
    </div>
    <p v-if="setupError" class="alert" role="alert">{{ t(`error.${setupError}`) }}</p>
  </div>
</template>
