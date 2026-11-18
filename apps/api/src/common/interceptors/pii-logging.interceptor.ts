import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';

// Sensitive Personally Identifiable Information (SPII) & Authentication Secrets
const SPII_AND_SECRET_KEYS =
  /^(password|passwordhash|smtppass|token|refreshtoken|accesstoken|authorization|cookie|secret|clientsecret|apikey|sendgridapikey|ssn|socialsecurity|nationalid|passport|driverslicense|taxid|tin|creditcard|cardnumber|pan|cvv|cvc|securitycode|pin|bankaccount|iban|routingnumber|privatekey|secretkey|turnstilesecretkey|discordwebhookurl|webhookurl|sessionid|authtoken|jwt|csrftoken)$/i;

// Encrypted attachment data & large binary payloads
const BINARY_PAYLOAD_KEYS =
  /^(ciphertext|attachmentcompressed|imagedata|dataurl|base64|filedata|attachmentpayload)$/i;

// Hash signatures (content/image hashes - password/token hashes are caught above in SPII)
const HASH_KEYS = /^(imagehash|filehash|checksum|contenthash|shasum|digest)$/i;

// Cryptographic initialization vectors / nonces
const IV_KEYS = /^(iv|authtag|nonce)$/i;

// Standard Personally Identifiable Information (PII)
const EMAIL_KEYS = /^(email|useremail|creatormail|recipientemail|senderemail)$/i;
const NAME_KEYS = /^(fullname|name|firstname|lastname|displayname|contactname)$/i;
const PHONE_KEYS = /^(phone|phonenumber|telephone|mobile|cellphone)$/i;
const ADDRESS_KEYS = /^(address|street|streetaddress|postalcode|zipcode)$/i;
const IP_KEYS = /^(ip|clientip|remoteip|ipaddress)$/i;

// System identifiers, storage keys, URLs, and status enums that must not be scrubbed for inline PII
const SYSTEM_AND_ID_KEYS =
  /^(id|ticketid|actorid|userid|assigneeid|authorid|auditid|roleid|sessionid|socketid|cuid|uuid|key|storagekey|storagetype|downloadurl|url|path|href|uri|route|endpoint|filename|mimetype|contenttype|status|priority|role|type|createdat|updatedat|resolvedat|closedat|deletedat|expiresat|dueat|firstresponsedueat|resolutiondueat)$/i;

const INLINE_EMAIL_REGEX = /([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
const INLINE_BEARER_REGEX =
  /\bBearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/gi;
const INLINE_JWT_REGEX =
  /\beyJ[A-Za-z0-9\-_]{10,}\.eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]+\b/g;

// Formatted phone numbers: requires explicit delimiters or parentheses / international prefix.
// Strictly avoids matching raw numbers, Unix timestamps (Date.now()), or UUID segments.
const INLINE_PHONE_REGEX =
  /(?:\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b|\+\d{1,3}[-.\s]\d{3,4}[-.\s]\d{3,4}\b|\(\d{3}\)\s*\d{3}[-.\s]?\d{4}\b/g;

// SSN: strictly 3 digits - 2 digits - 4 digits bounded by non-alphanumeric characters
const INLINE_SSN_REGEX = /(?<![0-9a-zA-Z])\d{3}[-.\s]\d{2}[-.\s]\d{4}(?![0-9a-zA-Z])/g;

// Formatted credit cards (4 blocks of 4 digits separated by hyphens or spaces)
const INLINE_FORMATTED_CARD_REGEX = /\b(?:\d{4}[-\s]){3}\d{1,4}\b/g;

// Raw continuous 13-19 digit card candidates (validated via Luhn and excluding millisecond timestamps)
const INLINE_RAW_CARD_REGEX = /\b\d{13,19}\b/g;
const INLINE_DATA_URL_REGEX = /data:image\/[a-zA-Z+.-]+;base64,[A-Za-z0-9+/=]{40,}/g;
const INLINE_DISCORD_WEBHOOK_REGEX =
  /https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/(\d+)\/[A-Za-z0-9_-]+/gi;
const INLINE_SENDGRID_KEY_REGEX = /\bSG\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return '[REDACTED_EMAIL]';
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  return `${local[0]}***@${domain}`;
}

export function maskName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '[REDACTED_PII]';
  return trimmed
    .split(/\s+/)
    .map((part) => (part.length > 0 ? `${part[0]}***` : ''))
    .join(' ');
}

export function maskPhone(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '[REDACTED_PHONE]';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `***-***-${digits.slice(-4)}`;
  }
  return '[REDACTED_PHONE]';
}

export function maskIp(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '[REDACTED_IP]';
  if (
    trimmed === '127.0.0.1' ||
    trimmed === '::1' ||
    trimmed === 'localhost' ||
    trimmed === '0.0.0.0'
  ) {
    return trimmed;
  }
  const parts = trimmed.split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.***.***`;
  }
  if (trimmed.includes(':')) {
    const colonParts = trimmed.split(':');
    return `${colonParts.slice(0, 2).join(':')}:****:****`;
  }
  return '[REDACTED_IP]';
}

export function isValidLuhn(digits: string): boolean {
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits.charAt(i), 10);
    if (Number.isNaN(n)) return false;
    if (alternate) {
      n *= 2;
      if (n > 9) n = (n % 10) + 1;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

export function scrubInlinePii(text: string): string {
  return text
    .replace(INLINE_BEARER_REGEX, 'Bearer [REDACTED]')
    .replace(INLINE_JWT_REGEX, '[REDACTED_TOKEN]')
    .replace(INLINE_DISCORD_WEBHOOK_REGEX, 'https://discord.com/api/webhooks/$1/[REDACTED]')
    .replace(INLINE_SENDGRID_KEY_REGEX, '[REDACTED_TOKEN]')
    .replace(INLINE_DATA_URL_REGEX, '[DATA_URL: image]')
    .replace(INLINE_EMAIL_REGEX, (_match, local: string, domain: string) => {
      return `${local[0]}***@${domain}`;
    })
    .replace(INLINE_PHONE_REGEX, '[REDACTED_PHONE]')
    .replace(INLINE_SSN_REGEX, '[REDACTED_SSN]')
    .replace(INLINE_FORMATTED_CARD_REGEX, '[REDACTED_CARD]')
    .replace(INLINE_RAW_CARD_REGEX, (match) => {
      // Exclude 13-digit Unix millisecond timestamps (2020-2033)
      if (/^1[6-9]\d{11}$/.test(match)) {
        return match;
      }
      if (isValidLuhn(match)) {
        return '[REDACTED_CARD]';
      }
      return match;
    });
}

/**
 * Recursively sanitizes and redacts SPII (passwords, tokens, cards, SSN),
 * PII (emails, names, phones, addresses, IPs), and large cryptographic image/hash blobs.
 */
export function redactPii(input: unknown, seen = new WeakSet<object>()): unknown {
  if (input === null || input === undefined) {
    return input;
  }

  if (typeof input === 'string') {
    if (input.startsWith('data:image/')) {
      return `[DATA_URL: image, ${input.length} chars]`;
    }
    const scrubbed = scrubInlinePii(input);
    if (scrubbed.length > 200) {
      return `${scrubbed.slice(0, 160)}... [truncated ${scrubbed.length} chars]`;
    }
    return scrubbed;
  }

  if (typeof input !== 'object') {
    return input;
  }

  if (input instanceof Date) {
    return input.toISOString();
  }

  if (Buffer.isBuffer(input)) {
    return `[Buffer: ${input.length} bytes]`;
  }

  if (seen.has(input)) {
    return '[Circular]';
  }
  seen.add(input);

  if (Array.isArray(input)) {
    return input.map((item) => redactPii(item, seen));
  }

  const redacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SPII_AND_SECRET_KEYS.test(key)) {
      redacted[key] = '[REDACTED]';
    } else if (BINARY_PAYLOAD_KEYS.test(key)) {
      if (typeof value === 'string') {
        const approxKb = ((value.length * 0.75) / 1024).toFixed(1);
        redacted[key] = `[ENCRYPTED_PAYLOAD: ~${approxKb} KB (${value.length} chars)]`;
      } else {
        redacted[key] = '[ENCRYPTED_PAYLOAD]';
      }
    } else if (HASH_KEYS.test(key)) {
      if (typeof value === 'string') {
        redacted[key] =
          value.length > 20
            ? `[HASH: ${value.slice(0, 8)}...${value.slice(-6)} (${value.length} chars)]`
            : value;
      } else {
        redacted[key] = '[HASH]';
      }
    } else if (IV_KEYS.test(key)) {
      redacted[key] = '[OMITTED]';
    } else if (EMAIL_KEYS.test(key) && typeof value === 'string') {
      redacted[key] = maskEmail(value);
    } else if (NAME_KEYS.test(key) && typeof value === 'string') {
      redacted[key] = maskName(value);
    } else if (PHONE_KEYS.test(key) && typeof value === 'string') {
      redacted[key] = maskPhone(value);
    } else if (IP_KEYS.test(key) && typeof value === 'string') {
      redacted[key] = maskIp(value);
    } else if (ADDRESS_KEYS.test(key) && typeof value === 'string') {
      redacted[key] = '[REDACTED_ADDRESS]';
    } else if (SYSTEM_AND_ID_KEYS.test(key)) {
      if (typeof value === 'string' && value.length > 250) {
        redacted[key] = `${value.slice(0, 200)}... [truncated ${value.length} chars]`;
      } else {
        redacted[key] = value;
      }
    } else {
      redacted[key] = redactPii(value, seen);
    }
  }

  return redacted;
}

@Injectable()
export class PiiRedactingLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<{
      method?: string;
      originalUrl?: string;
      url?: string;
      body?: unknown;
      query?: unknown;
      headers?: Record<string, string | string[] | undefined>;
    }>();
    const res = http.getResponse<{
      statusCode?: number;
      setHeader?: (name: string, value: string) => void;
    }>();

    const method = req.method || 'UNKNOWN';
    const rawUrl = req.originalUrl || req.url || '/';
    const safeUrl = scrubInlinePii(rawUrl);

    const incomingReqId =
      typeof req.headers?.['x-request-id'] === 'string'
        ? req.headers['x-request-id'].trim().slice(0, 64)
        : undefined;
    if (incomingReqId && typeof res.setHeader === 'function') {
      res.setHeader('X-Request-Id', incomingReqId);
    }

    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
    let safeBody: string | undefined;
    if (isMutation && req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
      const sanitized = redactPii(req.body);
      const str = JSON.stringify(sanitized);
      safeBody = str.length > 350 ? `${str.slice(0, 350)}... [truncated]` : str;
    }

    const startTime = Date.now();

    return next.handle().pipe(
      tap((responseData) => {
        const duration = Date.now() - startTime;
        const statusCode = res.statusCode ?? 200;
        const safeResponsePreview = this.summarizeResponse(responseData);

        const parts = [`${method} ${safeUrl} ${statusCode} - ${duration}ms`];
        if (incomingReqId) parts.push(`reqId=${incomingReqId}`);
        if (safeBody) parts.push(`req=${safeBody}`);
        if (safeResponsePreview) parts.push(`res=${safeResponsePreview}`);

        this.logger.log(parts.join(' | '));
      }),
      catchError((err) => {
        const duration = Date.now() - startTime;
        const statusCode = err?.status ?? err?.statusCode ?? 500;
        const errMsg = err?.response?.message
          ? Array.isArray(err.response.message)
            ? err.response.message.join(', ')
            : err.response.message
          : err?.message || 'Unknown error';
        const safeErrMsg = scrubInlinePii(String(errMsg));

        const parts = [`${method} ${safeUrl} ${statusCode} - ${duration}ms`];
        if (incomingReqId) parts.push(`reqId=${incomingReqId}`);
        if (safeBody) parts.push(`req=${safeBody}`);
        parts.push(`err="${safeErrMsg}"`);
        this.logger.warn(parts.join(' | '));
        throw err;
      }),
    );
  }

  protected summarizeResponse(data: unknown): string | undefined {
    if (data === undefined || data === null) return undefined;
    if (Buffer.isBuffer(data)) {
      return `[Buffer(${data.length} bytes)]`;
    }
    if (Array.isArray(data)) {
      return `[Array(${data.length})]`;
    }
    if (typeof data === 'object') {
      const sanitized = redactPii(data);
      const str = JSON.stringify(sanitized);
      return str.length > 300 ? `${str.slice(0, 300)}... [truncated]` : str;
    }
    const scrubbed = scrubInlinePii(String(data));
    return scrubbed.length > 200 ? `${scrubbed.slice(0, 200)}... [truncated]` : scrubbed;
  }
}
