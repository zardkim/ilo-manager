<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { FORCED, POWER_ACTIONS, type ActivityAction, type Device, type ErrorCode, type PowerAction, type PowerStatus } from '../../shared/types'
import AppIcon, { type IconName } from './AppIcon.vue'
import ServerPicture from './ServerPicture.vue'
import { useKnown, useTime } from './format'
import { useRefresh } from './polling'

const props = defineProps<{ device: Device; power: string | null }>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const known = useKnown()
const time = useTime()
const ICONS: Record<PowerAction, IconName> = { on: 'power', shutdown: 'power', force_off: 'force_off', force_restart: 'force_restart' }
const HISTORY_ICONS: Record<ActivityAction, IconName> = {
  ...ICONS, boot_once: 'usb', boot_order: 'boot', media_insert: 'media', media_eject: 'media', clear_IML: 'remove', clear_IEL: 'remove'
}
const status = ref<PowerStatus | null>(null)
const chosen = ref<PowerAction | null>(null)
const typedName = ref('')
const password = ref('')
const sending = ref(false)
const error = ref<ErrorCode | null>(null)

const forced = computed(() => chosen.value !== null && FORCED.includes(chosen.value))
const busy = computed(() => sending.value || Boolean(status.value?.active))
const canSend = computed(() => !busy.value && password.value !== '' && (!forced.value || typedName.value === props.device.name))

function fits(action: PowerAction): boolean {
  return props.power === (action === 'on' ? 'Off' : 'On')
}

function choose(action: PowerAction): void {
  chosen.value = action
  typedName.value = ''
  password.value = ''
  error.value = null
}

async function load(): Promise<void> {
  const before = status.value?.active
  const result = await window.ilo.powerStatus(props.device.id)
  if (!result.ok) return
  status.value = result.data
  if (before && !result.data.active) emit('changed')
}

async function send(): Promise<void> {
  const action = chosen.value
  if (!action || !canSend.value) return
  sending.value = true
  const result = await window.ilo.power(props.device.id, action, password.value, typedName.value)
  sending.value = false
  password.value = ''
  if (!result.ok && result.code === 'wrong_password') {
    error.value = result.code
    return
  }
  chosen.value = null
  if (!result.ok) error.value = result.code
  await load()
  emit('changed')
}

useRefresh(load, sending)

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  timer = setInterval(() => { if (status.value?.active) void load() }, 2000)
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <div class="card power">
    <div class="picture">
      <ServerPicture :power="power" :label="`${t('control.current')}: ${known('power', power)}`" />
      <span class="muted">{{ t('control.current') }}</span><strong>{{ known('power', power) }}</strong>
    </div>
    <div>
      <div class="power-actions">
        <div v-for="a in POWER_ACTIONS" :key="a" v-tip="t(`actionHelp.${a}`)">
          <button class="round" :class="a" :aria-label="t(`action.${a}`)" :disabled="busy || !fits(a)" @click="choose(a)">
            <AppIcon class="medium" :name="ICONS[a]" />
          </button>
          <span>{{ t(`action.${a}`) }}</span>
        </div>
      </div>
      <small>{{ t('control.checkAgain') }}</small>
    </div>
  </div>
  <p v-if="error && error !== 'wrong_password'" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
  <p v-if="sending" role="status">{{ t('control.sending') }}</p>
  <p v-else-if="status?.active" role="status">{{ t('control.waiting', { action: t(`action.${status.active.action}`) }) }}</p>
  <form v-if="chosen && !busy" class="card" role="alertdialog" :aria-label="t(`action.${chosen}`)" @submit.prevent="send">
    <h3>{{ t('control.confirm', { name: device.name, action: t(`action.${chosen}`) }) }}</h3>
    <p :class="{ alert: forced }">{{ t(`actionHelp.${chosen}`) }}</p>
    <p v-if="error === 'wrong_password'" class="alert" role="alert">{{ t('error.wrong_password') }}</p>
    <label v-if="forced">{{ t('control.typeName', { name: device.name }) }}
      <input v-model="typedName" autocomplete="off" />
    </label>
    <label>{{ t('control.password', { user: device.username }) }}
      <input v-model="password" type="password" maxlength="200" autocomplete="off" />
    </label>
    <div class="actions">
      <button type="button" autofocus @click="chosen = null">{{ t('common.cancel') }}</button>
      <button :class="forced ? 'danger' : 'primary'" :disabled="!canSend">{{ t(`action.${chosen}`) }}</button>
    </div>
  </form>
  <h3><AppIcon name="list" />{{ t('control.history') }}</h3>
  <p v-if="!status?.history.length" class="muted">{{ t('control.none') }}</p>
  <table v-else>
    <thead><tr>
      <th><span class="named"><AppIcon name="clock" />{{ t('control.time') }}</span></th><th><span class="named"><AppIcon name="power" />{{ t('control.action') }}</span></th><th><span class="named"><AppIcon name="healthy" />{{ t('control.result') }}</span></th><th class="nowrap"><span class="named"><AppIcon name="user" />{{ t('control.user') }}</span></th>
    </tr></thead>
    <tbody>
      <tr v-for="h in status.history" :key="h.id">
        <td class="nowrap">{{ time(h.created) }}</td><td class="nowrap"><span class="named"><AppIcon :name="HISTORY_ICONS[h.action]" />{{ t(`action.${h.action}`) }}</span></td>
        <td>{{ t(`result.${h.result}`) }}<template v-if="h.error"><br /><small>{{ t(`error.${h.error}`) }}</small></template></td>
        <td class="nowrap">{{ h.username }}</td>
      </tr>
    </tbody>
  </table>
</template>
