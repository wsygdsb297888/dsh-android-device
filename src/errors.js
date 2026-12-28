/**
 * Stable, actionable errors shared by Host tools, HTTP routes, and streams.
 * `code` is for programs; `message` and `hint` are for people (Chinese-first UI).
 */
export class AndroidDeviceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ hint?: string, details?: unknown, cause?: unknown }} [options]
   */
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AndroidDeviceError';
    this.code = code;
    this.hint = options.hint;
    this.details = options.details;
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }

  /** Human-readable one-line form for thrown Tool errors. */
  toToolMessage() {
    return `[${this.code}] ${this.message}${this.hint ? ` — ${this.hint}` : ''}`;
  }
}

/** @param {unknown} error */
export function toAndroidError(error) {
  if (error instanceof AndroidDeviceError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new AndroidDeviceError('ANDROID_DEVICE_ERROR', message || '未知错误', { cause: error });
}

/** @param {unknown} error */
export function serializeError(error) {
  if (error instanceof AndroidDeviceError) return error.toJSON();
  return {
    code: 'ANDROID_DEVICE_ERROR',
    message: error instanceof Error ? error.message : String(error),
  };
}
