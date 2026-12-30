<script setup lang="ts">
import { computed, onUnmounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode, ImageFile, MediaKind, MediaSlot, Result, VirtualMedia } from '../../shared/types'
import AppIcon from './AppIcon.vue'
import { useTime } from './format'
import { usePolling } from './polling'

const props = defineProps<{ device: Device; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode]; power: [] }>()
const { t, locale } = useI18n()
const time = useTime()
const { data, error, refresh } = usePolling(
  () => window.ilo.media(props.device.id), () => props.blocked, (code) => emit('auth', code))

const forms = reactive<Record<MediaKind, { image: ImageFile | null; url: string; boot: boolean }>>({
  floppy: { image: null, url: '', boot: false }, cd: { image: null, url: '', boot: true }
})
const working = ref<MediaKind | null>(null)
const ejecting = ref<MediaKind | null>(null)
const failed = ref<{ kind: MediaKind; code: ErrorCode } | null>(null)

const yesNo = (value: boolean): string => t(value ? 'media.yes' : 'media.no')
const source = (slot: MediaSlot): string =>
  slot.inserted ? t(slot.file ? 'media.pcFile' : slot.image ? 'media.scripted' : 'media.local') : t('media.none')
function size(bytes: number): string {
  const [value, unit] = bytes >= 1e9 ? [bytes / 2 ** 30, 'GiB'] : bytes >= 1e6 ? [bytes / 2 ** 20, 'MiB'] : [bytes / 1024, 'KiB']
  return `${new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value)} ${unit}`
}

const serving = computed(() => data.value?.slots.some((s) => s.file) ?? false)
const timer = setInterval(async () => {
  if (!serving.value) return
  const result = await window.ilo.imageProgress(props.device.id)
  if (!result.ok) return
  for (const { kind, read } of result.data) {
    const file = data.value?.slots.find((s) => s.kind === kind)?.file
    if (file) file.read = read
  }
}, 2000)
onUnmounted(() => clearInterval(timer))

async function run(kind: MediaKind, action: () => Promise<Result<VirtualMedia>>): Promise<void> {
  working.value = kind
  failed.value = null
  ejecting.value = null
  const result = await action()
  working.value = null
  if (result.ok) data.value = result.data
  else if (result.code === 'auth_failed' || result.code === 'password_required') emit('auth', result.code)
  else {
    failed.value = { kind, code: result.code }
    void refresh()
  }
}
async function pick(kind: MediaKind): Promise<void> {
  failed.value = null
  const result = await window.ilo.pickImage(props.device.id, kind)
  if (!result.ok) failed.value = { kind, code: result.code }
  else if (result.data) forms[kind].image = result.data
}
const insertImage = (kind: MediaKind): Promise<void> =>
  run(kind, () => window.ilo.insertImage(props.device.id, kind, forms[kind].boot))
const insert = (kind: MediaKind): Promise<void> =>
  run(kind, () => window.ilo.insertMedia(props.device.id, kind, forms[kind].url, forms[kind].boot))
const eject = (kind: MediaKind): Promise<void> => run(kind, () => window.ilo.ejectMedia(props.device.id, kind))
</script>

<template>
  <p v-if="error && !blocked" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
  <p v-if="data?.license === 'iLO Standard'" class="notice">{{ t('media.standard') }}</p>
  <div v-if="data" :class="{ stale: error }">
    <div v-for="slot in data.slots" :key="slot.kind" class="card">
      <h3><AppIcon :name="slot.kind === 'cd' ? 'media' : 'floppy'" />{{ t(`media.${slot.kind}`) }}</h3>
      <dl class="plain">
        <dt><AppIcon name="media" />{{ t('media.inserted') }}</dt><dd>{{ source(slot) }}</dd>
        <template v-if="slot.inserted">
          <dt><AppIcon name="link" />{{ t('media.connected') }}</dt><dd>{{ yesNo(slot.connected) }}</dd>
          <template v-if="slot.file">
            <dt><AppIcon name="disk" />{{ t('media.file') }}</dt><dd>{{ slot.file.name }} ({{ size(slot.file.size) }})</dd>
            <dt><AppIcon name="download" />{{ t('media.read') }}</dt>
            <dd><strong>{{ slot.file.read ? size(slot.file.read) : t('media.notRead') }}</strong></dd>
          </template>
          <dt v-if="slot.image"><AppIcon name="globe" />{{ t('media.url') }}</dt><dd v-if="slot.image">{{ slot.image }}</dd>
          <dt><AppIcon name="lock" />{{ t('media.readOnly') }}</dt><dd>{{ yesNo(slot.readOnly) }}</dd>
          <dt><AppIcon name="power" />{{ t('media.boot') }}</dt><dd>{{ yesNo(slot.bootNext) }}</dd>
        </template>
      </dl>
      <template v-if="slot.inserted">
        <p v-if="slot.file" class="notice">{{ t('media.keepOpen') }}</p>
        <div class="actions">
          <template v-if="ejecting !== slot.kind">
            <button class="primary with-icon" @click="emit('power')"><AppIcon name="power" />{{ t('media.goPower') }}</button>
            <button class="danger" :disabled="working !== null" @click="ejecting = slot.kind">{{ t('media.eject') }}</button>
          </template>
          <template v-else>
            <p class="full">{{ t('media.ejectConfirm') }}</p>
            <button class="danger" @click="eject(slot.kind)">{{ t('media.eject') }}</button>
            <button @click="ejecting = null">{{ t('common.cancel') }}</button>
          </template>
        </div>
      </template>
      <template v-else>
        <form @submit.prevent="insertImage(slot.kind)">
          <ol class="steps">
            <li>
              <button type="button" class="with-icon" :disabled="working !== null" @click="pick(slot.kind)"><AppIcon name="disk" />{{ t('media.pick') }}</button>
              <span v-if="forms[slot.kind].image"><strong>{{ forms[slot.kind].image!.name }}</strong> ({{ size(forms[slot.kind].image!.size) }})</span>
              <span v-else class="muted">{{ t(slot.kind === 'cd' ? 'media.pickIso' : 'media.pickImg') }}</span>
            </li>
            <li><label class="check"><input v-model="forms[slot.kind].boot" type="checkbox" />{{ t('media.bootOnce') }}</label></li>
            <li>
              <button class="primary with-icon" :disabled="working !== null || blocked || !forms[slot.kind].image">
                <AppIcon name="link" />{{ working === slot.kind ? t('media.working') : t('media.insert') }}
              </button>
            </li>
          </ol>
        </form>
        <details>
          <summary>{{ t('media.useUrl') }}</summary>
          <form @submit.prevent="insert(slot.kind)">
            <label>{{ t('media.url') }}
              <input
                v-model.trim="forms[slot.kind].url" type="url" required maxlength="500" spellcheck="false"
                :placeholder="slot.kind === 'cd' ? 'http://192.168.0.10/image.iso' : 'http://192.168.0.10/image.img'"
              />
            </label>
            <button :disabled="working !== null || blocked">{{ t('media.insertUrl') }}</button>
          </form>
        </details>
      </template>
      <p v-if="failed?.kind === slot.kind" class="alert" role="alert">{{ t(`error.${failed.code}`) }}</p>
    </div>
    <ul class="muted icons">
      <li><AppIcon name="info" />{{ t('media.how') }}</li>
      <li><AppIcon name="lock" />{{ t('media.firewall') }}</li>
      <li><AppIcon name="media" />{{ t('media.formats') }}</li>
      <li><AppIcon name="power" />{{ t('media.reset') }}</li>
    </ul>
    <p class="muted">{{ t('overview.collectedAt', { time: time(data.collectedAt) }) }}</p>
  </div>
</template>
