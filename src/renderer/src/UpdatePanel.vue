<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ErrorCode, UpdateInfo } from '../../shared/types'
import AppIcon from './AppIcon.vue'

defineProps<{ folded: boolean }>()
const emit = defineEmits<{ unfold: [] }>()
const { t } = useI18n()
const info = ref<UpdateInfo | null>(null)
const state = ref<'idle' | 'checking' | 'latest' | 'downloading'>('idle')
const error = ref<ErrorCode | null>(null)

/** A folded sidebar has no room for the message; the button opens the sidebar. */
const notice = computed(() => (error.value ? t(`error.${error.value}`) : t('update.available', { version: info.value?.available ?? '' })))

/** Only on request: this is the app's only connection outside the LAN. */
async function check(): Promise<void> {
  if (state.value === 'checking' || state.value === 'downloading') return
  state.value = 'checking'
  error.value = null
  const result = await window.ilo.checkUpdate()
  state.value = 'idle'
  if (!result.ok) { error.value = result.code; return }
  info.value = result.data
  if (!result.data.available) state.value = 'latest'
}

async function install(): Promise<void> {
  state.value = 'downloading'
  error.value = null
  const progress = setInterval(async () => {
    const result = await window.ilo.updateInfo()
    if (result.ok) info.value = result.data
  }, 500)
  const result = await window.ilo.installUpdate()
  clearInterval(progress)
  if (!result.ok) {
    state.value = 'idle'
    error.value = result.code
  }
}

onMounted(async () => {
  const result = await window.ilo.updateInfo()
  if (result.ok) info.value = result.data
})
</script>

<template>
  <div v-if="info" class="update" aria-live="polite">
    <button v-if="folded && (info.available || error)" v-tip="notice" :aria-label="notice" class="item attention" @click="emit('unfold')">
      <AppIcon :name="error ? 'warning' : 'download'" />
    </button>
    <div v-else-if="info.available" class="new-version">
      <strong>{{ t('update.available', { version: info.available }) }}</strong>
      <button class="primary with-icon" :disabled="state === 'downloading'" @click="install">
        <AppIcon name="download" />
        {{ state === 'downloading' ? t('update.downloading', { percent: info.percent }) : t('update.install') }}
      </button>
      <small>{{ t(info.manual ? 'update.drag' : 'update.restart') }}</small>
    </div>
    <button v-else v-tip="(folded ? `${t('update.check')}: ` : '') + t('tip.update', { version: info.current })" class="item" :disabled="state === 'checking'" @click="emit('unfold'); check()">
      <AppIcon name="update" /><span class="label">{{ state === 'checking' ? t('update.checking') : t('update.check') }}</span>
      <small class="label">{{ info.current }}</small>
    </button>
    <p v-if="state === 'latest' && !folded">{{ t('update.latest') }}</p>
    <p v-if="error && !folded" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
  </div>
</template>
