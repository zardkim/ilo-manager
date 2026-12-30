<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppIcon, { type IconName } from './AppIcon.vue'
import ServerPicture from './ServerPicture.vue'
import Thermometer from './Thermometer.vue'

/** Made by "npm run help-shots" from example data: <name>-<language>-<theme>.webp */
const FILES = import.meta.glob<string>('./help/*.webp', { eager: true, query: '?url', import: 'default' })
const TOPICS: { key: string; icon: IconName; shot?: string; ordered?: true }[] = [
  { key: 'add', icon: 'add', shot: 'add', ordered: true },
  { key: 'refresh', icon: 'overview', shot: 'overview' },
  { key: 'system', icon: 'system', shot: 'temperatures' },
  { key: 'events', icon: 'events', shot: 'events' },
  { key: 'power', icon: 'power', shot: 'power' },
  { key: 'boot', icon: 'boot', shot: 'boot', ordered: true },
  { key: 'unconfirmed', icon: 'clock' },
  { key: 'console', icon: 'console', shot: 'console', ordered: true },
  { key: 'media', icon: 'media', shot: 'media', ordered: true },
  { key: 'look', icon: 'theme' },
  { key: 'fingerprint', icon: 'lock' },
  { key: 'password', icon: 'user' },
  { key: 'data', icon: 'disk' }
]
const { t, locale } = useI18n()
const chosen = ref(TOPICS[0]!.key)
/** None for the page that explains the pictures. */
const topic = computed(() => TOPICS.find((item) => item.key === chosen.value))
const content = ref<HTMLElement | null>(null)
const zoomed = ref<string | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)
const lines = (key: string): string[] => t(`helpTopic.${key}.body`).split('\n')
const file = computed(() => (shot: string, theme: 'light' | 'dark'): string | undefined =>
  FILES[`./help/${shot}-${locale.value}-${theme}.webp`])

function open(shot: string): void {
  zoomed.value = shot
  dialog.value?.showModal()
}
function choose(key: string): void {
  chosen.value = key
  content.value?.scrollTo({ top: 0 })
}
</script>

<template>
  <section class="help">
    <nav class="topics" :aria-label="t('help.contents')">
      <h2><AppIcon name="help" />{{ t('help.title') }}</h2>
      <button class="item" :aria-current="topic ? undefined : 'page'" @click="choose('pictures')"><AppIcon name="info" />{{ t('help.pictures') }}</button>
      <button v-for="item in TOPICS" :key="item.key" class="item" :aria-current="item === topic ? 'page' : undefined" @click="choose(item.key)">
        <AppIcon :name="item.icon" />{{ t(`helpTopic.${item.key}.title`) }}
      </button>
    </nav>
    <div ref="content" class="topic">
    <article v-if="!topic" class="card">
      <h3><AppIcon name="info" />{{ t('help.pictures') }}</h3>
      <div class="legend">
        <div class="picture"><ServerPicture power="On" :label="t('help.on')" /><span>{{ t('help.on') }}</span></div>
        <div class="picture"><ServerPicture power="Off" :label="t('help.off')" /><span>{{ t('help.off') }}</span></div>
        <div class="picture"><Thermometer :celsius="30" :limit="60" /><span>{{ t('help.cool') }}</span></div>
        <div class="picture"><Thermometer :celsius="55" :limit="60" /><span>{{ t('help.hot') }}</span></div>
        <div class="picture"><AppIcon class="big" name="healthy" /><span>{{ t('help.healthy') }}</span></div>
        <div class="picture" data-health="Critical"><AppIcon class="big" name="alert" /><span>{{ t('help.problem') }}</span></div>
      </div>
      <p class="muted">{{ t('help.example') }}</p>
    </article>
    <article v-else :key="topic.key" class="card">
      <h3><AppIcon :name="topic.icon" />{{ t(`helpTopic.${topic.key}.title`) }}</h3>
      <component :is="topic.ordered ? 'ol' : 'ul'">
        <li v-for="line in lines(topic.key)" :key="line">{{ line }}</li>
      </component>
      <button v-if="topic.shot" class="shot" :aria-label="`${t('help.zoom')}: ${t(`helpTopic.${topic.key}.title`)}`" @click="open(topic.shot)">
        <picture>
          <source media="(prefers-color-scheme: dark)" :srcset="file(topic.shot, 'dark')" />
          <img :src="file(topic.shot, 'light')" alt="" width="1000" height="640" />
        </picture>
      </button>
    </article>
    </div>
    <dialog ref="dialog" :aria-label="t('help.zoom')" @click="dialog?.close()">
      <picture v-if="zoomed">
        <source media="(prefers-color-scheme: dark)" :srcset="file(zoomed, 'dark')" />
        <img :src="file(zoomed, 'light')" alt="" />
      </picture>
      <button class="with-icon" autofocus><AppIcon name="failed" />{{ t('common.close') }}</button>
    </dialog>
  </section>
</template>
