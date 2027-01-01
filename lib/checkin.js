import { appRuntimeFlag } from './appRuntime.js';

// Daily check-in for paying members (ADR-0257 amendment 2). Production turns it on with APP_RUNTIME_FLAGS.checkin; the
// older CHECKIN_ENABLED var still works elsewhere. Who may claim is decided in the database (0796), not here.
export const checkinEnabled = (env) => env?.CHECKIN_ENABLED === 'true' || appRuntimeFlag('checkin', env);
