import { AndroidDeviceError } from './errors.js';

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function abortError() {
  return new AndroidDeviceError('ABORTED', '操作已取消');
}

export function isAbortError(error) {
  return error instanceof AndroidDeviceError && error.code === 'ABORTED';
}

export function randomId(prefix = 'id') {
  return `${prefix}-${crypto.randomUUID()}`;
}

/**
 * Bound a UTF-8 string by bytes and report totals without ever cutting in the
 * middle of a surrogate pair.
 * @param {string} text
 * @param {number} maxBytes
 * @param {'head' | 'tail'} [strategy]
 */
export function truncateUtf8(text, maxBytes, strategy = 'head') {
  const total = Buffer.byteLength(text, 'utf8');
  if (total <= maxBytes) {
    return { text, truncated: false, total, returnedBytes: total };
  }
  const runes = Array.from(text);
  let decoded = '';
  let used = 0;
  if (strategy === 'tail') {
    for (let i = runes.length - 1; i >= 0; i -= 1) {
      const bytes = Buffer.byteLength(runes[i], 'utf8');
      if (used + bytes > maxBytes) break;
      decoded = runes[i] + decoded;
      used += bytes;
    }
  } else {
    for (const rune of runes) {
      const bytes = Buffer.byteLength(rune, 'utf8');
      if (used + bytes > maxBytes) break;
      decoded += rune;
      used += bytes;
    }
  }
  return {
    text: decoded,
    truncated: true,
    total,
    returnedBytes: Buffer.byteLength(decoded, 'utf8'),
  };
}

/** Format a tool value as one readable text block. */
export function renderValue(value) {
  if (typeof value === 'string') return [{ type: 'text', text: value }];
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

export function normalizeTextOutput(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trimEnd();
}

export function parseInteger(value, { name, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, fallback } = {}) {
  const number = value === undefined && fallback !== undefined ? fallback : Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(number) || number < min || number > max) {
    throw new AndroidDeviceError('INVALID_ARGUMENT', `${name || '参数'} 必须是 ${min}–${max} 之间的整数`, {
      details: { argument: name, value },
    });
  }
  return number;
}

export function parseNumber(value, { name, min = -Infinity, max = Infinity } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new AndroidDeviceError('INVALID_ARGUMENT', `${name || '参数'} 必须是有效数字`, {
      details: { argument: name, value },
    });
  }
  return number;
}

export function requireString(value, name, { max = 100000, allowEmpty = false } = {}) {
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
    throw new AndroidDeviceError('INVALID_ARGUMENT', `${name} 必须是非空字符串`);
  }
  if (value.length > max) {
    throw new AndroidDeviceError('INVALID_ARGUMENT', `${name} 过长（最多 ${max} 个字符）`);
  }
  return value;
}
