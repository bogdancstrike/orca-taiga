import { TaigaError } from './errors'

export type Address = { web: string; api: string }

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/

/** Accepts what people paste: no scheme, a trailing slash, the API address, or a page inside Taiga. */
export function parseAddress(input: string): Address {
  let text = input.trim()
  if (!text) throw new TaigaError('bad_address')
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.split(/[/:]/)[0]
    text = `${LOOPBACK.test(host) ? 'http' : 'https'}://${text}`
  }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new TaigaError('bad_address')
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
    throw new TaigaError('bad_address')
  }
  if (url.hostname === 'tree.taiga.io' || url.hostname === 'api.taiga.io' || url.hostname === 'taiga.io') {
    return { web: 'https://tree.taiga.io', api: 'https://api.taiga.io/api/v1' }
  }
  const path = url.pathname.replace(/\/(api(\/v1)?|project|login|discover|profile)(\/.*)?$/, '').replace(/\/+$/, '')
  const web = url.origin + path
  return { web, api: `${web}/api/v1` }
}

/** True when a password would cross the network unencrypted. */
export function isInsecure(input: string): boolean {
  try {
    const url = new URL(parseAddress(input).web)
    return url.protocol === 'http:' && !LOOPBACK.test(url.hostname)
  } catch {
    return false
  }
}
