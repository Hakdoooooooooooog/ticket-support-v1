import * as Sentry from '@sentry/nextjs';
import { createFrontendSentryOptions } from './src/lib/sentry-scrub';

const options = createFrontendSentryOptions('server', process.env);
const publicClientDsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

if (options.enabled) {
  Sentry.init({
    ...options,
    integrations: [
      Sentry.serveTunnelIntegration({
        path: '/monitoring',
        intercept: false,
        ...(publicClientDsn ? { allowedDsns: [publicClientDsn] } : {}),
      }),
    ],
  });
}
