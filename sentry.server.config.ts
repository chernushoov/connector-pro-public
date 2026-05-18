import * as Sentry from '@sentry/nextjs';

Sentry.init({
  dsn: process.env.SENTRY_DSN,

  // Performance
  tracesSampleRate: 0.1,

  // Environment
  environment: process.env.NODE_ENV,

  // Only in production
  enabled: process.env.NODE_ENV === 'production',
});
