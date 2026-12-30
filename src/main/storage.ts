import { DatabaseSync } from 'node:sqlite'
import {
  THEMES, type Activity, type ActivityAction, type Device, type ErrorCode, type EventList, type IloEvent,
  type LanguageSetting, type LogName, type PowerResult, type Theme
} from '../shared/types'
import { AppError } from './errors'

export interface NewDevice {
  name: string
  host: string
  username: string
  fingerprint: string
  secret: Uint8Array | null
}

export class Storage {
  private readonly db: DatabaseSync

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA foreign_keys = ON')
    const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version ?? 0)
    if (version < 1) {
      this.db.exec(`
        BEGIN;
        CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE devices (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          host TEXT NOT NULL UNIQUE,
          username TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE credentials (
          device_id INTEGER PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
          secret BLOB NOT NULL
        );
        PRAGMA user_version = 1;
        COMMIT;
      `)
    }
    if (version < 2) {
      this.db.exec(`
        BEGIN;
        CREATE TABLE event_logs (
          device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          number INTEGER NOT NULL,
          created TEXT,
          updated TEXT,
          severity TEXT,
          message TEXT NOT NULL,
          PRIMARY KEY (device_id, number)
        );
        ALTER TABLE devices ADD COLUMN events_synced_at TEXT;
        PRAGMA user_version = 2;
        COMMIT;
      `)
    }
    if (version < 3) {
      // No foreign key: the record of an action outlives the device entry.
      this.db.exec(`
        BEGIN;
        CREATE TABLE activity_logs (
          id INTEGER PRIMARY KEY,
          host TEXT NOT NULL,
          username TEXT NOT NULL,
          action TEXT NOT NULL,
          result TEXT NOT NULL,
          error TEXT,
          created TEXT NOT NULL
        );
        PRAGMA user_version = 3;
        COMMIT;
      `)
    }
    if (version < 4) {
      this.db.exec(`
        BEGIN;
        CREATE TABLE log_events (
          device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          log TEXT NOT NULL,
          number INTEGER NOT NULL,
          created TEXT,
          updated TEXT,
          severity TEXT,
          message TEXT NOT NULL,
          count INTEGER,
          kind INTEGER,
          PRIMARY KEY (device_id, log, number)
        );
        INSERT INTO log_events (device_id, log, number, created, updated, severity, message)
          SELECT device_id, 'IML', number, created, updated, severity, message FROM event_logs;
        DROP TABLE event_logs;
        CREATE TABLE log_syncs (
          device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
          log TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (device_id, log)
        );
        INSERT INTO log_syncs SELECT id, 'IML', events_synced_at FROM devices WHERE events_synced_at IS NOT NULL;
        ALTER TABLE devices DROP COLUMN events_synced_at;
        PRAGMA user_version = 4;
        COMMIT;
      `)
    }
    // Left over from a crash while an action was being watched.
    this.db.exec("UPDATE activity_logs SET result = 'unconfirmed' WHERE result = 'waiting'")
  }

  getLanguage(): LanguageSetting {
    const value = this.db.prepare("SELECT value FROM settings WHERE key = 'language'").get()?.value
    return value === 'ko' || value === 'en' ? value : 'system'
  }

  setLanguage(value: LanguageSetting): void {
    this.db.prepare("INSERT INTO settings VALUES ('language', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(value)
  }

  getTheme(): Theme {
    const value = this.db.prepare("SELECT value FROM settings WHERE key = 'theme'").get()?.value
    return THEMES.find((theme) => theme === value) ?? 'system'
  }

  setTheme(value: Theme): void {
    this.db.prepare("INSERT INTO settings VALUES ('theme', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(value)
  }

  devices(): Device[] {
    return this.db.prepare(`
      SELECT d.id, d.name, d.host, d.username, d.fingerprint, c.device_id IS NOT NULL AS saved
      FROM devices d LEFT JOIN credentials c ON c.device_id = d.id ORDER BY d.name
    `).all().map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      host: String(r.host),
      username: String(r.username),
      fingerprint: String(r.fingerprint),
      passwordSaved: Boolean(r.saved)
    }))
  }

  device(id: number): Device {
    const found = this.devices().find((d) => d.id === id)
    if (!found) throw new AppError('not_found')
    return found
  }

  secret(id: number): Uint8Array | null {
    const value = this.db.prepare('SELECT secret FROM credentials WHERE device_id = ?').get(id)?.secret
    return value instanceof Uint8Array ? value : null
  }

  hasHost(host: string): boolean {
    return this.devices().some((d) => d.host === host)
  }

  add(device: NewDevice): Device {
    this.db.exec('BEGIN')
    try {
      const { lastInsertRowid } = this.db
        .prepare('INSERT INTO devices (name, host, username, fingerprint, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(device.name, device.host, device.username, device.fingerprint, new Date().toISOString())
      if (device.secret) {
        this.db.prepare('INSERT INTO credentials VALUES (?, ?)').run(lastInsertRowid, device.secret)
      }
      this.db.exec('COMMIT')
      return this.device(Number(lastInsertRowid))
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  setSecret(id: number, secret: Uint8Array): void {
    this.db.prepare('UPDATE credentials SET secret = ? WHERE device_id = ?').run(secret, id)
  }

  events(id: number, log: LogName): EventList {
    const synced = this.db.prepare('SELECT at FROM log_syncs WHERE device_id = ? AND log = ?').get(id, log)?.at
    const events = this.db
      .prepare('SELECT number, created, updated, severity, message, count, kind FROM log_events WHERE device_id = ? AND log = ? ORDER BY number DESC')
      .all(id, log) as unknown as IloEvent[]
    return { collectedAt: typeof synced === 'string' ? synced : null, events: events.map((e) => ({ ...e })) }
  }

  /** All or nothing, so an interrupted sync cannot leave a gap behind. */
  saveEvents(id: number, log: LogName, events: IloEvent[], now: Date): void {
    this.db.exec('BEGIN')
    try {
      const insert = this.db.prepare('INSERT OR REPLACE INTO log_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      for (const e of events) insert.run(id, log, e.number, e.created, e.updated, e.severity, e.message, e.count, e.kind)
      this.db.prepare('INSERT OR REPLACE INTO log_syncs VALUES (?, ?, ?)').run(id, log, now.toISOString())
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  startActivity(device: Device, action: ActivityAction): number {
    return Number(this.db
      .prepare("INSERT INTO activity_logs (host, username, action, result, created) VALUES (?, ?, ?, 'requested', ?)")
      .run(device.host, device.username, action, new Date().toISOString()).lastInsertRowid)
  }

  updateActivity(id: number, result: PowerResult, error: ErrorCode | null = null): void {
    this.db.prepare('UPDATE activity_logs SET result = ?, error = ? WHERE id = ?').run(result, error, id)
  }

  activities(host: string): Activity[] {
    return this.db
      .prepare('SELECT id, username, action, result, error, created FROM activity_logs WHERE host = ? ORDER BY id DESC LIMIT 50')
      .all(host).map((r) => ({ ...r })) as unknown as Activity[]
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM devices WHERE id = ?').run(id)
  }

  close(): void {
    this.db.close()
  }
}
