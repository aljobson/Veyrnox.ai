import * as Sentry from '@sentry/react-native';
import * as Device from 'expo-device';
import type { ComponentType } from 'react';
import { APP_ENV } from './config';
import { crashEnvironment } from './crashEnvironment';
import { renderErrorReport, safeErrorName } from './renderErrorReport';
import { scrubBreadcrumb, scrubEvent } from './scrub';

// The DSN is public by design (it only allows sending events). No DSN, or a development build, means
// nothing is sent. Store privacy labels and the privacy policy must say crash data is collected.
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

let started = false;

export function initCrashReporting(): boolean {
    if (started || __DEV__ || !DSN) return started;
    Sentry.init({
        dsn: DSN,
        environment: crashEnvironment(APP_ENV, Device.isDevice),
        sendDefaultPii: false,
        tracesSampleRate: 0,
        beforeSend: (event) => scrubEvent(event),
        beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    });
    started = true;
    return true;
}

// Sentry's wrapper mounts its app-start profiler immediately. In development, or in a build
// without a DSN, initCrashReporting intentionally does not start a client; wrapping anyway makes
// the SDK emit a React Native warning banner over the app's first controls. Only install the
// wrapper after the client has actually started.
export function withCrashReporting<P extends Record<string, unknown>>(component: ComponentType<P>): ComponentType<P> {
    return started ? Sentry.wrap(component) : component;
}

// A named warning from our own guards (a request loop was stopped), with only the tags given: nothing about the person.
export function captureIssue(message: string, tags: Record<string, string>): void {
    if (!started) return;
    Sentry.captureMessage(message, { level: 'warning', tags });
}

// A screen failed to draw. Sends the error's class name and stack frames so the failing line can be
// found; the message never leaves the device.
export function captureRenderError(error: Error, boundary: 'root' | 'signed_in'): void {
    if (!started) return;
    Sentry.captureException(renderErrorReport(error), { level: 'warning', tags: { boundary, error: safeErrorName(error) } });
}
