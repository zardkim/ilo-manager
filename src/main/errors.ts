import type { ErrorCode } from '../shared/types'

/** Carries a translatable code only, so secrets never reach the UI or logs. */
export class AppError extends Error {
  /** detail: a plain fact the user needs, such as an address; never a secret. */
  constructor(readonly code: ErrorCode, readonly detail?: string) {
    super(code)
  }
}

/**
 * macOS 15 and later refuse an app without the Local Network permission with
 * this error, which otherwise means that the address does not answer.
 */
export function noAnswer(error: unknown, other: ErrorCode, platform: string = process.platform): AppError {
  const blocked = platform === 'darwin' && (error as NodeJS.ErrnoException)?.code === 'EHOSTUNREACH'
  return new AppError(blocked ? 'mac_blocked' : other)
}
