import { init } from '@sentry/nextjs';
import { webMonitoringOptions } from './lib/monitoring/sentry';

init({ ...webMonitoringOptions('node'), enableOpenTelemetrySetup: false });
