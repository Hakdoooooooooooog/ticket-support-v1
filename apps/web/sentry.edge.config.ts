import * as Sentry from '@sentry/nextjs';
import { createFrontendSentryOptions } from './src/lib/sentry-scrub';

const options = createFrontendSentryOptions('edge', process.env);

if (options.enabled) {
  Sentry.init(options);
}
