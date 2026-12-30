export const ERROR_CODES = [
  'invalid_input', 'not_private', 'host_not_found', 'unreachable', 'mac_blocked', 'timeout',
  'fingerprint_mismatch', 'auth_failed', 'permission_denied', 'unsupported',
  'bad_response', 'not_ilo', 'password_required', 'encryption_unavailable',
  'duplicate', 'not_found', 'save_failed',
  'update_unavailable', 'update_invalid', 'update_failed',
  'power_busy', 'power_state', 'power_unknown', 'power_refused', 'firmware_blocked', 'confirm_name', 'wrong_password',
  'license_required', 'media_url', 'media_refused', 'media_unknown', 'media_file', 'media_in_use', 'report_refused',
  'change_refused', 'change_unknown', 'internal'
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

export type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; detail?: string }

export type Language = 'ko' | 'en'
export type LanguageSetting = Language | 'system'

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

export interface Settings { setting: LanguageSetting; language: Language; theme: Theme }

export interface ProbeResult {
  host: string
  ip: string
  fingerprint: string
  managerType: string
  firmware: string | null
}

export interface Device {
  id: number
  name: string
  host: string
  username: string
  fingerprint: string
  passwordSaved: boolean
}

export interface AddDeviceInput {
  host: string
  name: string
  username: string
  password: string
  savePassword: boolean
  fingerprint: string
}

export interface Overview {
  collectedAt: string
  model: string | null
  hostName: string | null
  power: string | null
  health: string | null
  bios: string | null
  cpuModel: string | null
  cpuCount: number | null
  memoryGiB: number | null
  firmware: string | null
  license: string | null
  firmwareAdvice: 'ok' | 'update_recommended' | 'vulnerable' | 'unknown'
}

export interface Hardware {
  collectedAt: string
  /** x and y are iLO's grid positions from 0 to 15; y = 0 is the front of the server. */
  temperatures: {
    name: string; place: string | null; celsius: number; critical: number | null; fatal: number | null; health: string | null
    x: number | null; y: number | null
  }[]
  fans: { name: string; percent: number | null; health: string | null }[]
  powerSupplies: { name: string; health: string | null }[]
  memory: { slot: string; sizeGiB: number | null; type: string | null; mhz: number | null; status: string | null }[]
}

export interface IloEvent {
  /** iLO's running number; unlike the entry ID it survives a log clear. */
  number: number
  created: string | null
  updated: string | null
  severity: string | null
  message: string
  /** How often it happened; iLO updates a repeated event in place. */
  count: number | null
  /** IML only: iLO's number for the kind of event. */
  kind: number | null
}

export const LOGS = ['IML', 'IEL'] as const
export type LogName = (typeof LOGS)[number]

export interface EventList { collectedAt: string | null; events: IloEvent[] }

export const POWER_ACTIONS = ['on', 'shutdown', 'force_off', 'force_restart'] as const
export type PowerAction = (typeof POWER_ACTIONS)[number]
/** These can lose data, so the user must type the device name. */
export const FORCED: readonly PowerAction[] = ['force_off', 'force_restart']

/**
 * requested: sent or about to be sent; waiting: accepted, state not reached yet;
 * accepted: accepted and cannot be confirmed (restart); unconfirmed: time ran out.
 */
export type PowerResult = 'requested' | 'waiting' | 'done' | 'accepted' | 'unconfirmed' | 'failed'

export type ActivityAction = PowerAction | 'media_insert' | 'media_eject' | 'boot_once' | 'boot_order' | 'clear_IML' | 'clear_IEL'

export interface Activity {
  id: number
  username: string
  action: ActivityAction
  result: PowerResult
  error: ErrorCode | null
  created: string
}

export interface PowerStatus { active: Activity | null; history: Activity[] }

/** target is "None" when the server starts in its normal order. */
export interface BootStatus { target: string; supported: string[] }

export type MediaKind = 'floppy' | 'cd'

export interface MediaSlot {
  kind: MediaKind
  inserted: boolean
  connected: boolean
  /** Empty for local media connected through a console. */
  image: string | null
  readOnly: boolean
  bootNext: boolean
  /** Set when this app is serving the image from this PC. */
  file: ImageFile | null
}

/** read counts the bytes iLO has fetched so far. */
export interface ImageFile { name: string; size: number; read: number }

export interface VirtualMedia { collectedAt: string; license: string | null; slots: MediaSlot[] }

export const INFO_TOPICS = [
  'overview', 'summary', 'processors', 'memory', 'network', 'devices', 'storage', 'firmware', 'software', 'diagnostics', 'port'
] as const
export type InfoTopic = (typeof INFO_TOPICS)[number]

/** One value as iLO sent it; null means iLO gives no value. */
export interface InfoCell {
  value: string | null
  /** Text group used to translate known values. */
  group?: 'state' | 'subsystem'
  time?: true
}

/** Titles, keys and columns are text keys; a section has either facts or rows. */
export interface InfoSection {
  title: string
  number?: number
  facts?: { key: string; value: InfoCell }[]
  columns?: string[]
  rows?: InfoCell[][]
  note?: string
}

export interface Info { collectedAt: string; sections: InfoSection[] }

/** manual: the user finishes the update by hand (macOS). */
export interface UpdateInfo { manual: boolean; current: string; available: string | null; percent: number }

export interface Api {
  getSettings(): Promise<Result<Settings>>
  setLanguage(setting: LanguageSetting): Promise<Result<Settings>>
  setTheme(theme: Theme): Promise<Result<Settings>>
  listDevices(): Promise<Result<Device[]>>
  probe(host: string): Promise<Result<ProbeResult>>
  addDevice(input: AddDeviceInput): Promise<Result<Device>>
  removeDevice(id: number): Promise<Result<null>>
  /** password is only needed when none is saved or remembered for this run. */
  overview(id: number, password?: string): Promise<Result<Overview>>
  hardware(id: number): Promise<Result<Hardware>>
  info(id: number, topic: InfoTopic): Promise<Result<Info>>
  /** sync=false returns only what is stored on this PC. */
  events(id: number, log: LogName, sync: boolean): Promise<Result<EventList>>
  /** Clears the log on iLO; events already read stay on this PC. */
  clearLog(id: number, log: LogName, confirmName: string): Promise<Result<EventList>>
  /** Returns false when the user cancels the save dialog. */
  saveCsv(name: string, content: string): Promise<Result<boolean>>
  /** Resolves once iLO accepted the command; follow powerStatus for the outcome. */
  power(id: number, action: PowerAction, password: string, confirmName?: string): Promise<Result<null>>
  powerStatus(id: number): Promise<Result<PowerStatus>>
  boot(id: number): Promise<Result<BootStatus>>
  /** Applies to the next start only and never restarts the server. */
  setBoot(id: number, target: string): Promise<Result<BootStatus>>
  /** The lasting boot order, first device first, in iLO's own names. */
  bootOrder(id: number): Promise<Result<string[]>>
  setBootOrder(id: number, devices: string[]): Promise<Result<string[]>>
  media(id: number): Promise<Result<VirtualMedia>>
  /** iLO itself reads the image from this LAN address. */
  insertMedia(id: number, kind: MediaKind, url: string, bootNext: boolean): Promise<Result<VirtualMedia>>
  /** Lets the user choose an image on this PC; null when cancelled. */
  pickImage(id: number, kind: MediaKind): Promise<Result<ImageFile | null>>
  /** Serves the chosen image to this iLO only, and connects it. */
  insertImage(id: number, kind: MediaKind, bootNext: boolean): Promise<Result<VirtualMedia>>
  /** How much iLO has read; does not contact the device. */
  imageProgress(id: number): Promise<Result<{ kind: MediaKind; read: number }[]>>
  ejectMedia(id: number, kind: MediaKind): Promise<Result<VirtualMedia>>
  /** Opens iLO's own HTML5 console in a separate window, or focuses it. */
  openConsole(id: number): Promise<Result<null>>
  updateInfo(): Promise<Result<UpdateInfo>>
  checkUpdate(): Promise<Result<UpdateInfo>>
  /** Downloads, verifies and starts the installer, then quits the app. */
  installUpdate(): Promise<Result<null>>
}
