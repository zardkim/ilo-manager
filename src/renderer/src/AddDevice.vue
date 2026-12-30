<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Device, ErrorCode, ProbeResult } from '../../shared/types'
import AppIcon from './AppIcon.vue'

const emit = defineEmits<{ added: [device: Device]; cancel: [] }>()
const { t } = useI18n()
const host = ref('')
const found = ref<ProbeResult | null>(null)
const approved = ref(false)
const name = ref('')
const username = ref('')
const password = ref('')
const savePassword = ref(true)
const busy = ref(false)
const error = ref<ErrorCode | null>(null)
const detail = ref('')

function reset(): void {
  found.value = null
  approved.value = false
}

async function check(): Promise<void> {
  reset()
  error.value = null
  busy.value = true
  const result = await window.ilo.probe(host.value)
  busy.value = false
  if (!result.ok) { error.value = result.code; detail.value = result.detail ?? ''; return }
  found.value = result.data
  name.value ||= result.data.host
}

async function submit(): Promise<void> {
  if (!found.value || !approved.value) return
  error.value = null
  busy.value = true
  const result = await window.ilo.addDevice({
    host: found.value.host,
    fingerprint: found.value.fingerprint,
    name: name.value,
    username: username.value,
    password: password.value,
    savePassword: savePassword.value
  })
  busy.value = false
  if (!result.ok) { error.value = result.code; detail.value = result.detail ?? ''; return }
  password.value = ''
  emit('added', result.data)
}
</script>

<template>
  <section class="narrow">
    <h2><AppIcon name="add" />{{ t('add.title') }}</h2>
    <form @submit.prevent="check">
      <label><span class="named"><AppIcon name="globe" />{{ t('add.host') }}</span>
        <input v-model="host" required autofocus maxlength="300" @input="reset" />
        <small>{{ t('add.hostHint') }}</small>
      </label>
      <div class="actions">
        <button class="primary" :disabled="busy">{{ busy && !found ? t('add.checking') : t('add.check') }}</button>
        <button type="button" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      </div>
    </form>
    <p v-if="error" class="alert" role="alert">{{ t(`error.${error}`) }}<span v-if="detail"> ({{ detail }})</span></p>
    <form v-if="found" class="card" @submit.prevent="submit">
      <h3><AppIcon name="server" />{{ t('add.found') }}</h3>
      <p>{{ found.managerType }} · {{ t('add.firmware') }} {{ found.firmware ?? t('common.unknown') }} · {{ found.ip }}</p>
      <p v-if="found.managerType !== 'iLO 4'" class="notice">{{ t('add.untested', { type: found.managerType }) }}</p>
      <p><strong class="named"><AppIcon name="lock" />{{ t('add.fingerprint') }}</strong></p>
      <code>{{ found.fingerprint }}</code>
      <p class="muted">{{ t('add.fingerprintHelp') }}</p>
      <label class="check"><input v-model="approved" type="checkbox" required />{{ t('add.approve') }}</label>
      <label><span class="named"><AppIcon name="tag" />{{ t('add.name') }}</span><input v-model="name" required maxlength="100" /></label>
      <label><span class="named"><AppIcon name="user" />{{ t('add.username') }}</span><input v-model="username" required maxlength="100" autocomplete="off" /></label>
      <label><span class="named"><AppIcon name="lock" />{{ t('add.password') }}</span><input v-model="password" type="password" required maxlength="200" autocomplete="off" /></label>
      <label class="check"><input v-model="savePassword" type="checkbox" />{{ t('add.save') }}</label>
      <small>{{ t('add.saveHint') }}</small>
      <div class="actions">
        <button class="primary" :disabled="busy || !approved">{{ busy ? t('add.submitting') : t('add.submit') }}</button>
      </div>
    </form>
  </section>
</template>
