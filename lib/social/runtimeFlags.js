// Publish controls share one binding to stay within Cloudflare's 128 text-binding limit.
const KEYS = Object.freeze({
    PUBLISH_MULTI_ACCOUNT_ENABLED: 'multiAccount',
    PUBLISH_PLANS_ENABLED: 'plans',
    PUBLISH_TIKTOK_VIDEO_ENABLED: 'tiktokVideo',
    PUBLISH_INSTAGRAM_VIDEO_ENABLED: 'instagramVideo',
    PUBLISH_FACEBOOK_VIDEO_ENABLED: 'facebookVideo',
    PUBLISH_X_VIDEO_ENABLED: 'xVideo',
    PUBLISH_LINKEDIN_VIDEO_ENABLED: 'linkedinVideo',
    PUBLISH_VIDEO_DESTINATIONS_ENABLED: 'videoDestinations',
    PUBLISH_INBOX_ENABLED: 'inbox',
    PUBLISH_INBOX_WORKFLOWS_ENABLED: 'inboxWorkflows',
    PUBLISH_SMARTLINKS_ENABLED: 'smartlinks',
    PUBLISH_CONTENT_PRESETS_ENABLED: 'contentPresets',
    PUBLISH_QUEUES_ENABLED: 'queues',
    PUBLISH_APPROVALS_ENABLED: 'approvals',
    PUBLISH_TEAMS_ENABLED: 'teams',
    PUBLISH_CONTENT_VARIANTS_ENABLED: 'variants',
    PUBLISH_REPORTS_ENABLED: 'reports',
    PUBLISH_SCHEDULED_REPORTS_ENABLED: 'scheduledReports',
    PUBLISH_REPORT_EXPORTS_ENABLED: 'reportExports',
    PUBLISH_REPORT_DELIVERY_ENABLED: 'reportDelivery',
    PUBLISH_CUSTOMER_API_ENABLED: 'customerApi',
    PUBLISH_CUSTOMER_WEBHOOKS_ENABLED: 'customerWebhooks',
    PUBLISH_ADS_ENABLED: 'ads',
    PUBLISH_COMMERCE_ENABLED: 'commerce',
    PUBLISH_RSS_AUTOLISTS_ENABLED: 'rssAutolists',
    PUBLISH_AUTOMATION_ENABLED: 'automation',
    PUBLISH_FACEBOOK_ENABLED: 'facebook',
});

export function publishRuntimeFeatureEnabled(name, env = process.env) {
    if (!Object.hasOwn(KEYS, name) || !env || typeof env !== 'object') return false;
    // Retain the individual variables for local tests and emergency rollback.
    if (Object.hasOwn(env, name)) return env[name] === 'true';
    const raw = env.PUBLISH_RUNTIME_FLAGS;
    if (typeof raw !== 'string' || raw.length > 1024) return false;
    try {
        const flags = JSON.parse(raw);
        if (!flags || typeof flags !== 'object' || Array.isArray(flags) ||
            Object.keys(flags).some((key) => !Object.values(KEYS).includes(key) || !['true', 'false'].includes(flags[key]))) return false;
        return flags[KEYS[name]] === 'true';
    } catch { return false; }
}
