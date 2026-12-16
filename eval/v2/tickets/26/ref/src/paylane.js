// PayLane payment gateway (docs/paylane-api.md).
import crypto from 'node:crypto'

/** Request signature per "Request signing": sorted non-empty params, &key=secret, HMAC-SHA256, uppercase hex. */
export function sign(params, secret) {
  const canonical = Object.keys(params)
    .filter(k => k !== 'sign' && params[k] !== '' && params[k] !== null && params[k] !== undefined)
    .sort()
    .map(k => `${k}=${params[k]}`)
    .join('&')
  return crypto.createHmac('sha256', secret).update(`${canonical}&key=${secret}`).digest('hex').toUpperCase()
}
