import { t } from './i18n';
import { ApiError, type ApiClient } from './api';

// Everything the Account screen shows that is not a screen of its own: legal
// links, contact addresses, the age rule and the in-app report call (ADR-0110).

export const LEGAL_LINKS = [
    { label: t('account.termsofservice'), labelKey: 'account.legal.terms', route: '/legal/terms' },
    { label: t('account.privacypolicy'), labelKey: 'account.legal.privacy', route: '/legal/privacy' },
    { label: t('account.acceptableusepolicy'), labelKey: 'account.legal.aup', route: '/legal/aup' },
    { label: t('account.refunds'), labelKey: 'account.legal.refunds', route: '/legal/refund' },
] as const;

export const SUPPORT_EMAIL = 'support@veyrnox.com';
// The App Store page with the review form open. The system's own rating sheet (lib/storeReview.ts) may show nothing, so a
// button that a person taps opens this page instead. The site links the same page once it is live (lib/appRating.js).
export const APP_STORE_REVIEW_URL = 'https://apps.apple.com/app/id6824181474?action=write-review';
export const PRIVACY_EMAIL = 'privacy@veyrnox.com';
export const LEGAL_EMAIL = 'legal@veyrnox.com';

// Company details, as on the site's About page (app/legal/_lib/entity.js). Change both together.
export const ABOUT_FACTS = [
    { labelKey: 'abt.f.legal', value: 'Veyrnox Ltd' },
    { labelKey: 'abt.f.trading', value: 'Veyrnox.ai' },
    { labelKey: 'abt.f.number', value: '17299951' },
    { labelKey: 'abt.f.registered', value: 'England & Wales' },
    { labelKey: 'abt.f.office', value: 'Suite RA01, 195-197 Wood Street, London, England, E17 3NU' },
] as const;

// The privacy policy says the service is not intended for anyone under 18.
export const MIN_AGE = 18;

// Mirrors CATEGORIES and the subject kinds in app/api/v1/reports/route.js.
export const REPORT_CATEGORIES = [
    { id: 'csam', label: t('account.sexualcontentinvolvingaminor') },
    { id: 'intimate_image', label: t('account.intimateimagesharedwithoutconsent') },
    { id: 'real_person', label: t('account.realpersonshownwithoutconsent') },
    { id: 'violence', label: t('account.violenceorgore') },
    { id: 'hate', label: t('account.hateorharassment') },
    { id: 'fraud', label: t('account.scamorfraud') },
    { id: 'copyright', label: t('account.copyright') },
    { id: 'other', label: t('account.somethingelse') },
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number]['id'];
export type ReportSubject = 'job' | 'cinema_title' | 'other';

export interface ReportInput {
    readonly kind: ReportSubject;
    readonly subjectId: string | null;
    readonly category: ReportCategory;
    readonly details: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DETAILS = 2000;
const MIN_OTHER_DETAILS = 10;

// The same rules the server applies, so a bad report is caught before the request.
export function validateReport(input: ReportInput): string | null {
    if (!REPORT_CATEGORIES.some((c) => c.id === input.category)) return t('account.choosewhatiswrong');
    if (input.kind === 'other') {
        if (input.subjectId !== null) return t('account.thisreportisnotaboutoneitem');
        if (input.details.trim().length < MIN_OTHER_DETAILS) return t('account.tellusalittlemoreatleast');
    } else if (!input.subjectId || !UUID_RE.test(input.subjectId)) {
        return t('account.thisitemcannotbereported');
    }
    if (input.details.length > MAX_DETAILS) return t('account.thatistoolong2000charactersat');
    return null;
}

export function reportErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        if (err.code === 'too_many_open_reports') return t('account.youhaveseveralopenreportsWewill');
        if (err.code === 'rate_limited') return t('account.toomanyrequestsTryagainina');
        if (err.status === 0) return t('account.noconnectionCheckyournetworkandtry');
    }
    return t('account.thereportdidnotsendTryagain');
}

// Sends one report. A repeat for the same item answers with the first report, not an error.
export async function submitReport(api: Pick<ApiClient, 'request'>, input: ReportInput): Promise<{ replayed: boolean }> {
    const invalid = validateReport(input);
    if (invalid) throw new Error(invalid);
    const result = await api.request<{ replayed?: boolean }>('/api/v1/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            subject_kind: input.kind,
            subject_id: input.subjectId,
            category: input.category,
            details: input.details.trim(),
        }),
    });
    return { replayed: result.replayed === true };
}
