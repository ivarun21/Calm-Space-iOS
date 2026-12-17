// Production-safe logger: debug/info silent in release, warn/error data
// sanitized so private student data never reaches device logs.

const SENSITIVE_KEYS = new Set([
  'password',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'authorization',
  'apikey',
  'api_key',
  'secret',
  'registration_number',
  'registrationnumber',
  'phone',
  'phone_number',
  'email',
  'content',
  'message',
  'message_text',
  'body',
  'text',
  'journal',
  'gratitude',
  'mood',
  'latitude',
  'longitude',
  'lat',
  'lng',
  'location',
  'coordinates',
  'push_token',
  'expo_push_token',
  'device_token',
]);

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT_PATTERN = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const LONG_DIGITS_PATTERN = /\b\d{7,}\b/g;

export function scrubString(value: string): string {
  return value
    .replace(JWT_PATTERN, '[REDACTED_JWT]')
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(LONG_DIGITS_PATTERN, '[REDACTED_NUMBER]');
}

export function sanitizeForLog(data: unknown, depth = 0): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data === 'string') return scrubString(data);
  if (typeof data === 'number' || typeof data === 'boolean') return data;
  if (data instanceof Error) {
    return { name: data.name, message: scrubString(data.message) };
  }
  if (depth > 4) return '[Truncated]';
  if (Array.isArray(data)) {
    return data.slice(0, 20).map((item) => sanitizeForLog(item, depth + 1));
  }
  if (typeof data === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      clean[key] = SENSITIVE_KEYS.has(key.toLowerCase())
        ? '[REDACTED]'
        : sanitizeForLog(value, depth + 1);
    }
    return clean;
  }
  return '[Unserializable Data]';
}

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

class Logger {
  private static instance: Logger;
  private isDev = __DEV__;

  private constructor() {}

  public static getInstance(): Logger {
    if (!Logger.instance) {
      Logger.instance = new Logger();
    }
    return Logger.instance;
  }

  private format(message: string, data?: unknown): string {
    const safeMessage = scrubString(message);
    if (data === undefined) return `[CalmSpace] ${safeMessage}`;
    let sanitizedData: string;
    try {
      sanitizedData = JSON.stringify(sanitizeForLog(data));
    } catch {
      sanitizedData = '[Unserializable Data]';
    }
    return `[CalmSpace] ${safeMessage} ${sanitizedData}`;
  }

  public debug(message: string, data?: unknown) {
    if (this.isDev) {
      console.log(this.format(message, data));
    }
  }

  public info(message: string, data?: unknown) {
    if (this.isDev) {
      console.log(this.format(message, data));
    }
  }

  public warn(message: string, data?: unknown) {
    console.warn(this.format(message, data));
  }

  public error(message: string, error?: unknown) {
    console.error(this.format(message, error));
  }

  /**
   * Sensitive operations: development only, and even there the data is
   * sanitized — never log raw private content.
   */
  public sensitive(message: string, sensitiveData?: unknown) {
    if (this.isDev) {
      console.log(this.format(`[SENSITIVE] ${message}`, sensitiveData));
    }
  }

  // Kept for callers that typed the level explicitly.
  public log(level: LogLevel, message: string, data?: unknown) {
    this[level](message, data);
  }
}

export const logger = Logger.getInstance();
