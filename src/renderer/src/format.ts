import { useI18n } from 'vue-i18n'

/** Translates known values and shows anything else as the device sent it. */
export function useKnown(): (group: string, value: string | null) => string {
  const { t, te } = useI18n()
  return (group, value) => {
    if (!value) return t('common.unknown')
    // "Good, In Use" and "GoodInUse" are the same state in iLO's two interfaces.
    const key = `${group}.${value.replace(/\W/g, '')}`
    return te(key) ? t(key) : value
  }
}

export function useTime(): (iso: string | null) => string {
  const { t, locale } = useI18n()
  return (iso) => {
    const date = iso ? new Date(iso) : null
    if (!date || Number.isNaN(date.getTime())) return t('common.unknown')
    return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }).format(date)
  }
}
