// Error type shared by all modules. `code` is a short machine-readable string.
export class AppError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AppError'
    this.code = code
  }
}

export function notFound(what, id) {
  return new AppError('NOT_FOUND', `${what} ${id} not found`)
}

export function invalid(message) {
  return new AppError('INVALID', message)
}
