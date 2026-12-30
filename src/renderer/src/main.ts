import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import en from '../../locales/en.json'
import ko from '../../locales/ko.json'
import App from './App.vue'
import './style.css'
import { tip } from './tip'

const i18n = createI18n({ legacy: false, locale: 'en', fallbackLocale: 'en', messages: { en, ko } })
createApp(App).use(i18n).directive('tip', tip).mount('#app')
