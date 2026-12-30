/** Pages of one device, in menu order; each name is also its icon and text key. */
export const PAGES = ['overview', 'system', 'ilolog', 'events', 'diagnostics', 'console', 'media', 'boot', 'power', 'network'] as const
export type Page = (typeof PAGES)[number]
