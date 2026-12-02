import { init } from '@sentry/nextjs';
import { webMonitoringOptions } from './lib/monitoring/sentry';

if (process.env.NEXT_PUBLIC_SENTRY_DSN) init(webMonitoringOptions('browser'));
