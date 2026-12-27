export class EnvEditorError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'EnvEditorError'
    this.code = code
  }
}

export function statusFor(code: string): number {
  switch (code) {
    case 'UNAUTHORIZED':
    case 'SESSION_EXPIRED':
      return 401
    case 'FORBIDDEN':
    case 'PERMISSION':
      return 403
    case 'NOT_FOUND':
      return 404
    case 'EXTERNAL_CHANGE':
      return 409
    case 'TOO_LARGE':
      return 413
    case 'MISSING_DOTENVX':
    case 'UNSUPPORTED_DOTENVX':
    case 'SAVE_FAILED':
      return 500
    default:
      return 400
  }
}
