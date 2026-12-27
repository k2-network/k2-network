export type ReceiverErrorCode = 'INVALID_INPUT' | 'NON_INTENT' | 'UNKNOWN_INTENT' | 'NO_JUDGE' | 'MATCH_TIMEOUT' | 'JUDGE_FAILED' | 'DUPLICATE_PLUGIN'

/** Every failure is explicit; none of them can be read as a match. */
export class K2Error extends Error {
  readonly code: ReceiverErrorCode
  constructor(code: ReceiverErrorCode, message: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options)
    this.name = 'K2Error'
    this.code = code
  }
}
