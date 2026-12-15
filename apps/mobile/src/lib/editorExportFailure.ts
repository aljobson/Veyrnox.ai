/**
 * Why an export on this device stopped, in a form that is safe to show, read out to support and
 * write to the device log. Only values from the fixed lists below pass. A file name, a path, an id,
 * the project's own text or an Apple error text can therefore never appear; those become `unknown`.
 */
export type EditorExportStage = 'sources' | 'sound' | 'start' | 'picture' | 'write' | 'finish';

const CODES: ReadonlySet<string> = new Set([
    // The phone's general codes.
    'unsupported-platform', 'module-missing', 'invalid-input', 'unsupported-codec', 'corrupt-media', 'busy', 'disk-full', 'work-limit', 'write-failed',
    // It stopped, and the person did not ask for that: a time limit, or a call or a locked phone in between.
    'interrupted',
    // The phone refused the call before our own drawing code ran.
    'native-call-refused',
    // An edit the phone cannot draw.
    'unsupported-frame',
    // A source file which is not ready.
    'held', 'revoked', 'expired', 'offline', 'missing-source', 'invalid-source', 'source-too-large', 'download-failed',
]);

/** Every reason the phone's own export code can give. A test keeps this equal to the native files. */
export const EDITOR_EXPORT_REASONS: ReadonlySet<string> = new Set([
    'artifact-too-large', 'audio-append-failed', 'audio-backpressure-timeout', 'audio-bound-at-begin', 'audio-buffer-copy-failed',
    'audio-mix-too-large', 'audio-range-empty', 'audio-reader-ended-early', 'audio-reader-output-refused', 'audio-reader-start-failed', 'audio-reader-unavailable',
    'audio-source-range-too-large', 'audio-too-short', 'audio-track-missing', 'audio-working-set-too-large', 'background-crop-failed',
    'background-scale-failed', 'compositor-context-failed', 'compositor-crop-failed', 'compositor-decode-failed', 'compositor-filter-failed',
    'compositor-resize-failed', 'compositor-source-unavailable', 'custom-font-unavailable', 'empty-media', 'encoded-codec-mismatch',
    'file-outside-editor-roots', 'frame-batch-too-large', 'frame-count-mismatch', 'invalid-artifact', 'invalid-audio-clip',
    'invalid-audio-effects', 'invalid-audio-eq', 'invalid-audio-mix', 'invalid-audio-processing', 'invalid-compositor-layer',
    'invalid-compositor-plan', 'invalid-encode-codec', 'invalid-encode-settings', 'invalid-frame-batch', 'invalid-frame-descriptor',
    'invalid-frame-sequence', 'invalid-graphic', 'invalid-identity', 'invalid-mask', 'invalid-mix-automation', 'invalid-pcm-artifact',
    'invalid-pcm-buffer', 'invalid-pcm-request', 'invalid-pcm-size', 'invalid-pcm-timestamp', 'invalid-speed-curve', 'missing-video-format',
    'noise-sample-too-short', 'pcm-segments-too-many', 'pcm-too-large', 'semantic-mask-source-changed', 'semantic-mask-unavailable',
    'unexpected-pcm-format', 'unexpected-video-codec', 'unknown-artifact', 'unreadable-media', 'unsafe-file-url',
    'unsupported-channel-layout', 'video-append-failed', 'video-backpressure-timeout', 'writer-failed-audio', 'writer-failed-video',
    'writer-finish-failed', 'writer-finish-timeout', 'writer-input-refused', 'writer-start-failed',
]);

export type EditorExportFailureDetail = {
    readonly stage: EditorExportStage;
    readonly code: string;
    readonly reason?: string;
    readonly frame?: number;
    /** The number of an Apple error, never its text. */
    readonly errorNumber?: number;
};

const listed = (values: ReadonlySet<string>, value: unknown) => typeof value === 'string' && values.has(value) ? value : 'unknown';
export const editorExportReason = (value: unknown): string | undefined =>
    value === undefined || value === null ? undefined : listed(EDITOR_EXPORT_REASONS, value);
export const editorExportErrorNumber = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 2 ** 31 ? value : undefined;

export function editorExportFailureDetail(stage: EditorExportStage, failure: unknown, frame?: number): EditorExportFailureDetail {
    const raw = failure && typeof failure === 'object' ? failure as { code?: unknown; reason?: unknown; errorNumber?: unknown } : {};
    const reason = editorExportReason(raw.reason), errorNumber = editorExportErrorNumber(raw.errorNumber);
    return { stage, code: listed(CODES, raw.code), ...(reason ? { reason } : {}),
        ...(frame !== undefined ? { frame } : {}), ...(errorNumber !== undefined ? { errorNumber } : {}) };
}

/** For example `picture, compositor-filter-failed, frame 0`. The same words in every language, so support can read them. */
export function editorExportCode({ stage, code, reason, frame, errorNumber }: EditorExportFailureDetail): string {
    const cause = !reason || reason === code ? [code] : reason === 'unknown' ? [code, reason] : [reason];
    return [stage, ...cause, ...(errorNumber !== undefined ? [`error ${errorNumber}`] : []), ...(frame !== undefined ? [`frame ${frame}`] : [])].join(', ');
}

/** Which message goes with the code. Only a full phone may speak of the phone's storage. */
export const editorExportMessage = ({ stage, code }: EditorExportFailureDetail, soundOnly = false): 'disk-full' | 'work-limit' | 'interrupted' | 'sound-failed' | 'picture-failed' =>
    code === 'disk-full' || code === 'work-limit' || code === 'interrupted' ? code : soundOnly || stage === 'sound' ? 'sound-failed' : 'picture-failed';

/** The phone says `cancelled` for every stop, also for one that nobody asked for. Only the person's own Cancel may keep that name. */
export const editorExportUnasked = <T extends { readonly code: string }>(failure: T): T =>
    failure.code === 'cancelled' ? { ...failure, code: 'interrupted' } : failure;

/** A frame the phone refused. Its text holds no more than the two listed values. */
export class EditorFrameError extends Error {
    readonly code: string;
    readonly reason?: string;
    readonly errorNumber?: number;
    constructor(code: unknown, reason?: unknown, errorNumber?: unknown) {
        const safe = listed(CODES, code === 'cancelled' ? 'interrupted' : code); super(safe); this.name = 'EditorFrameError';
        this.code = safe; this.reason = editorExportReason(reason); this.errorNumber = editorExportErrorNumber(errorNumber);
    }
}
