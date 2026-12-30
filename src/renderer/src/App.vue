<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { THEMES, type Device, type ErrorCode, type LanguageSetting, type Result, type Settings, type Theme } from '../../shared/types'
import logo from '../../../build/icon.svg'
import AddDevice from './AddDevice.vue'
import AppIcon from './AppIcon.vue'
import DeviceOverview from './DeviceOverview.vue'
import HelpPage from './HelpPage.vue'
import { PAGES, type Page } from './pages'
import UpdatePanel from './UpdatePanel.vue'

const { t, locale } = useI18n()
const ready = ref(false)
const setting = ref<LanguageSetting>('system')
const theme = ref<Theme>('system')
const devices = ref<Device[]>([])
const selectedId = ref<number | null>(null)
const adding = ref(false)
const help = ref(false)
const page = ref<Page>('overview')
const error = ref<ErrorCode | null>(null)
const folded = ref(localStorage.getItem('sidebar') === 'folded')
const selected = computed(() => devices.value.find((d) => d.id === selectedId.value))

function fold(value: boolean): void {
  folded.value = value
  localStorage.setItem('sidebar', value ? 'folded' : 'open')
}

/** A folded sidebar shows only icons, so its tooltips also give the name. */
const hint = (name: string, text: string): string => (folded.value ? `${name}: ${text}` : text)

function applySettings(result: Result<Settings>): void {
  if (!result.ok) { error.value = result.code; return }
  setting.value = result.data.setting
  theme.value = result.data.theme
  locale.value = result.data.language
  document.documentElement.lang = result.data.language
}

async function changeLanguage(event: Event): Promise<void> {
  applySettings(await window.ilo.setLanguage((event.target as HTMLSelectElement).value as LanguageSetting))
}

async function changeTheme(event: Event): Promise<void> {
  applySettings(await window.ilo.setTheme((event.target as HTMLSelectElement).value as Theme))
}

function openPage(device: number, next: Page): void {
  selectedId.value = device
  page.value = next
  adding.value = false
  help.value = false
}

async function reload(select?: number): Promise<void> {
  const result = await window.ilo.listDevices()
  if (!result.ok) { error.value = result.code; return }
  devices.value = result.data
  selectedId.value = select ?? result.data[0]?.id ?? null
}

async function added(device: Device): Promise<void> {
  adding.value = false
  await reload(device.id)
}

onMounted(async () => {
  applySettings(await window.ilo.getSettings())
  await reload()
  ready.value = true
})
</script>

<template>
  <div v-if="ready" class="layout" :class="{ folded }">
    <aside>
      <div class="brand">
        <h1><img :src="logo" alt="" width="36" height="36" /><span class="label">iLO Manager</span></h1>
        <button
          class="icon-only" v-tip="t(folded ? 'tip.unfold' : 'tip.fold')" :aria-label="t('app.sidebar')" :aria-expanded="!folded"
          @click="fold(!folded)"
        ><AppIcon :name="folded ? 'unfold' : 'fold'" /></button>
      </div>
      <p class="muted label">{{ t('app.tagline') }}</p>
      <div class="section">
        <h2 class="label">{{ t('devices.title') }}</h2>
        <button class="icon-only"  v-tip="t('tip.add')" :aria-label="t('devices.add')" :aria-current="adding" @click="adding = true; help = false">
          <AppIcon name="add" />
        </button>
      </div>
      <nav v-for="d in devices" :key="d.id" :aria-label="d.name">
        <button v-tip="folded ? `${d.name} (${d.host})` : t('tip.device', { name: d.name })" class="device" :aria-expanded="d.id === selectedId" @click="openPage(d.id, d.id === selectedId ? page : 'overview')">
          <AppIcon name="server" /><span class="label"><strong>{{ d.name }}</strong><span class="muted">{{ d.host }}</span></span>
        </button>
        <div v-if="d.id === selectedId" class="menu">
          <button
            v-for="name in PAGES" :key="name" v-tip="hint(t(`tabs.${name}`), t(`tip.${name}`))" class="item" :aria-current="!adding && !help && page === name ? 'page' : undefined"
            @click="openPage(d.id, name)"
          ><AppIcon :name="name" /><span class="label">{{ t(`tabs.${name}`) }}</span></button>
        </div>
      </nav>
      <div class="footer">
        <UpdatePanel :folded="folded" @unfold="fold(false)" />
        <button v-tip="hint(t('help.title'), t('tip.help'))" class="item" :aria-current="help ? 'page' : undefined" @click="help = true; adding = false">
          <AppIcon name="help" /><span class="label">{{ t('help.title') }}</span>
        </button>
        <label v-tip="hint(t('app.theme'), t('tip.theme'))" class="item language">
          <AppIcon :name="theme === 'system' ? 'theme' : theme" />
          <select :value="theme" :aria-label="t('app.theme')" @change="changeTheme">
            <option v-for="name in THEMES" :key="name" :value="name">{{ t(`theme.${name}`) }}</option>
          </select>
        </label>
        <label v-tip="hint(t('app.language'), t('tip.language'))" class="item language">
          <AppIcon name="language" />
          <select :value="setting" :aria-label="t('app.language')" @change="changeLanguage">
            <option value="system">{{ t('app.system') }}</option>
            <option value="ko" lang="ko">한국어</option>
            <option value="en" lang="en">English</option>
          </select>
        </label>
      </div>
    </aside>
    <main>
      <p v-if="error" class="alert" role="alert">{{ t(`error.${error}`) }}</p>
      <HelpPage v-if="help" />
      <AddDevice v-else-if="adding" @added="added" @cancel="adding = false" />
      <DeviceOverview v-else-if="selected" :key="selected.id" :device="selected" :page="page" @removed="reload()" @open="page = $event" />
      <div v-else class="empty">
        <p>{{ t('devices.empty') }}</p>
        <button class="primary" @click="adding = true">{{ t('devices.add') }}</button>
      </div>
    </main>
  </div>
</template>
