export type TaigaErrorCode =
  | 'bad_address'
  | 'bad_credentials'
  | 'signed_out'
  | 'network'
  | 'redirected'
  | 'not_taiga'
  | 'conflict'
  | 'forbidden'
  | 'not_found'
  | 'rejected'
  | 'server'

const MESSAGES: Record<TaigaErrorCode, string> = {
  bad_address: 'That is not a valid Taiga address.',
  bad_credentials: 'Wrong username or password.',
  signed_out: 'Your Taiga session ended. Log in again.',
  network: 'Taiga could not be reached. Check the address and your connection.',
  redirected: 'Taiga redirected to another address. Enter the final address, usually https://.',
  not_taiga: 'No Taiga API answered at that address.',
  conflict: 'Someone else changed this item. It was reloaded; try again.',
  forbidden: 'Your Taiga account is not allowed to do that.',
  not_found: 'Taiga no longer has that item.',
  rejected: 'Taiga refused the change.',
  server: 'Taiga had an internal error. Try again later.'
}

/** An expected failure. The worker turns it into an `Answer` with this code and message. */
export class TaigaError extends Error {
  code: TaigaErrorCode
  constructor(code: TaigaErrorCode, detail?: string) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code])
    this.code = code
  }
}
