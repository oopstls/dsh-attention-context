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

/**
 * Coded errors for everything added from now on: code is E_<MODULE>_<NNN>, numbered per module
 * from 001 in the order the errors were added. Existing codes above stay as they are.
 */
export function codedError(module, n, message) {
  return new AppError(`E_${module.toUpperCase()}_${String(n).padStart(3, '0')}`, message)
}
