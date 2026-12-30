<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode } from '../../shared/types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ device: Device; blocked: boolean }>()
const emit = defineEmits<{ auth: [code: ErrorCode] }>()
const { t } = useI18n()
const state = ref<'idle' | 'opening' | 'opened'>('idle')
const error = ref<ErrorCode | null>(null)

async function open(): Promise<void> {
  state.value = 'opening'
  error.value = null
  const result = await window.ilo.openConsole(props.device.id)
  state.value = result.ok ? 'opened' : 'idle'
  if (result.ok) return
  if (result.code === 'auth_failed' || result.code === 'password_required') emit('auth', result.code)
  else error.value = result.code
}
</script>

<template>
  <div class="card">
    <p class="named first"><AppIcon class="big" name="console" />{{ t('console.intro') }}</p>
    <div class="actions">
      <button class="primary with-icon" :disabled="blocked || state === 'opening'" @click="open"><AppIcon name="console" />{{ t('console.open') }}</button>
    </div>
    <p v-if="state !== 'idle'" role="status">{{ t(`console.${state}`) }}</p>
    <ul class="icons">
      <li><AppIcon name="info" />{{ t('console.input') }}</li>
      <li><AppIcon name="license" />{{ t('console.license') }}</li>
      <li><AppIcon name="power" />{{ t('console.powerNote') }}</li>
    </ul>
  </div>
  <p v-if="error" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
</template>
