export const APP_VERSION = 'v1.0.0';
export const UPLOADS_DISABLED_MESSAGE = 'Attachment uploads are currently disabled.';

function requirePublicEnv(
  name: string,
  value: string | undefined,
  minLength = 1,
): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length < minLength) {
    const message =
      minLength > 1
        ? `[ENV ERROR] ${name} is mandatory and must be at least ${minLength} characters.`
        : `[ENV ERROR] ${name} environment variable is required and not configured.`;
    console.error(message);
    throw new Error(message);
  }
  return trimmed;
}

export const API_BASE_URL = requirePublicEnv(
  'NEXT_PUBLIC_API_URL',
  process.env.NEXT_PUBLIC_API_URL,
);

export const ATTACHMENT_ENCRYPTION_KEY = requirePublicEnv(
  'NEXT_PUBLIC_ATTACHMENT_KEY',
  process.env.NEXT_PUBLIC_ATTACHMENT_KEY,
  32,
);

export function getWsBaseUrl(): string {
  const explicitWs = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (explicitWs) {
    return explicitWs.replace(/\/api$/, '').replace(/\/$/, '');
  }
  if (/^https?:\/\//i.test(API_BASE_URL)) {
    return API_BASE_URL.replace(/\/api$/, '').replace(/\/$/, '');
  }
  const message =
    '[ENV ERROR] NEXT_PUBLIC_WS_URL is mandatory when NEXT_PUBLIC_API_URL uses a relative proxy path.';
  console.error(message);
  throw new Error(message);
}
