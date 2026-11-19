export const OTP_COOLDOWN_SECONDS = 60;
export const OTP_TTL_MINUTES = 15;
export const OTP_MAX_ATTEMPTS = 5;

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const ACCESS_TOKEN_TTL_LABEL = '15m';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REFRESH_ROTATION_GRACE_MS = 10_000;
export const REFRESH_COOKIE_NAME = 'rt';
export const REFRESH_TOKEN_PREFIX = 'rt_';

export const BCRYPT_SALT_ROUNDS = 10;
export const STAGED_REGISTRATION_TTL_MS = 60 * 60 * 1000;

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_TIMEOUT_MS = 5_000;
export const TURNSTILE_TOKEN_TTL_MS = 5 * 60 * 1000;
export const TURNSTILE_REPLAY_CACHE_MAX = 5_000;
export const TURNSTILE_RETRY_LIMIT = 3;
