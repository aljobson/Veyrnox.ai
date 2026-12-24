import { carouselDocumentation } from './social/carouselDocumentation.js';
import { MCP_UPLOAD_MAX_BYTES, MCP_UPLOAD_TYPES } from './mcpUpload.js';
import { publicAuthOrigin } from './publicAuthHost.js';
const origin = (process.env.PUBLIC_HOST || 'https://veyrnox.ai').replace(/\/$/, '');
const oauthOrigin = publicAuthOrigin(process.env.SUPABASE_URL || 'https://xdxdzmsztyzbnzeforxx.supabase.co');

const json = { 'application/json': { schema: { type: 'object', additionalProperties: true } } };
const response = (description) => ({ description, content: json });
const secured = [{ oauth: ['openid', 'email', 'profile'] }];

export const developerOpenApi = {
    openapi: '3.1.0',
    info: {
        title: 'Veyrnox Developer API', version: '1.0.0',
        description: 'Generate AI media, inspect jobs and download owned assets. OAuth 2.1 access tokens are required.',
    },
    servers: [{ url: `${origin}/api/v1/developer` }],
    externalDocs: { description: 'Veyrnox developer guide', url: `${origin}/developers` },
    components: {
        schemas: {
            MediaSlot: { type: 'object', properties: { label: { type: 'string', description: 'Source label; clients translate it using their label catalog.' }, required: { type: 'boolean' }, maxFiles: { type: 'integer', minimum: 1, maximum: 3, description: 'Effective number of files this slot accepts for the model.' }, maxPixels: { type: 'integer' }, maxSeconds: { type: 'number' }, minSeconds: { type: 'number' }, minSide: { type: 'integer' }, maxSide: { type: 'integer' } } },
            UploadGrant: { type: 'object', required: ['key', 'upload_url', 'method', 'headers', 'content_type', 'max_bytes', 'expires_in'], properties: {
                key: { type: 'string' }, upload_url: { type: 'string', format: 'uri' }, method: { const: 'PUT' },
                headers: { type: 'object', additionalProperties: { type: 'string' }, description: 'Send every header exactly as given; they are part of the signature.' },
                content_type: { type: 'string' }, max_bytes: { type: 'integer' }, expires_in: { type: 'integer', description: 'Seconds until upload_url stops working.' },
                reserved: { type: 'boolean' }, reserved_until: { type: 'string', format: 'date-time' } } },
            ModelCatalog: { type: 'object', properties: { count: { type: 'integer' }, models: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, credits: { type: 'integer' }, capabilities: { type: 'object', properties: { media: { type: 'object', additionalProperties: { $ref: '#/components/schemas/MediaSlot' } } } } } } } } },
        },
        securitySchemes: {
            oauth: {
                type: 'oauth2',
                flows: { authorizationCode: {
                    authorizationUrl: `${oauthOrigin}/auth/v1/oauth/authorize`,
                    tokenUrl: `${oauthOrigin}/auth/v1/oauth/token`,
                    scopes: { openid: 'Identify the signed-in user', email: 'Read the account email', profile: 'Read basic profile data' },
                } },
            },
        },
    },
    security: secured,
    paths: {
        '/': { get: { operationId: 'getApi', summary: 'Describe the API', responses: { 200: response('API links') } } },
        '/me': { get: { operationId: 'getMe', summary: 'Read the authenticated developer identity', responses: { 200: response('Identity') } } },
        '/models': { get: { operationId: 'listModels', summary: 'List active media models and prices', responses: { 200: { description: 'Model catalog with effective reference limits', content: { 'application/json': { schema: { $ref: '#/components/schemas/ModelCatalog' } } } } } } },
        '/estimates': { post: {
            operationId: 'estimateGeneration', summary: 'Calculate the maximum credit charge',
            requestBody: { required: true, content: { 'application/json': { schema: {
                type: 'object', required: ['model_id'], properties: { model_id: { type: 'string' }, duration_seconds: { type: 'integer', minimum: 1, maximum: 600 } },
            } } } }, responses: { 200: response('Credit estimate'), 400: response('Invalid request'), 404: response('Model not found') },
        } },
        '/balance': { get: { operationId: 'getBalance', summary: 'Read the account credit balance', responses: { 200: response('Credit balance') } } },
        '/uploads': { post: {
            operationId: 'reserveUpload', summary: 'Reserve a short-lived upload URL for a source file',
            description: 'Free. Send the file bytes to upload_url with an HTTP PUT and exactly the returned headers before expires_in seconds pass, then name the key in references of createGeneration with origin "upload" and consent true. Set consent only after the account holder confirms they have the rights to the file. Upload from a server or native client: storage does not accept browser uploads from other origins. An account can hold 20 unused uploads or 200 MiB, whichever comes first; they are removed after 24 hours.',
            requestBody: { required: true, content: { 'application/json': { schema: {
                type: 'object', required: ['content_type', 'size_bytes'], properties: {
                    content_type: { type: 'string', enum: MCP_UPLOAD_TYPES },
                    size_bytes: { type: 'integer', minimum: 1, maximum: MCP_UPLOAD_MAX_BYTES, description: 'Exact file size. Images and audio: 20 MiB maximum. Video: 100 MiB maximum.' },
                },
            } } } }, responses: {
                200: { description: 'Upload grant', content: { 'application/json': { schema: { $ref: '#/components/schemas/UploadGrant' } } } },
                400: response('Type not allowed, size missing or file too large'), 402: response('Insufficient credits'),
                409: response('Account not ready'), 429: response('Rate limited, or too many unused uploads'), 502: response('Upload could not be signed'), 503: response('Uploads temporarily unavailable'),
            },
        } },
        '/generations': {
            get: { operationId: 'listGenerations', summary: 'List owned generations', parameters: [
                { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } },
                { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } },
                { name: 'before_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
            ], responses: { 200: response('Generation page') } },
            post: {
                operationId: 'createGeneration', summary: 'Create a generation after confirming its maximum credit charge',
                requestBody: { required: true, content: { 'application/json': { schema: {
                    type: 'object', required: ['model_id', 'idempotency_key', 'confirmed_credits', 'inputs'],
                    allOf: [{ if: { required: ['references'] }, then: { not: { anyOf: ['source_key', 'source_keys', 'source_assets'].map(key => ({ required: [key] })) } } }],
                    properties: { model_id: { type: 'string' }, idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
                        confirmed_credits: { type: 'integer', minimum: 0 }, inputs: { type: 'object' }, consent: { type: 'boolean' },
                        references: { type: 'array', maxItems: 9, description: 'Ordered references; repeated slots up to catalog capabilities.media[slot].maxFiles (1–3). At most three per kind, including endImage as image. Do not combine with legacy source fields. Retrying a key with changed model, inputs or reference order returns idempotency_conflict.', items: { oneOf: ['upload', 'asset'].map(origin => ({ type: 'object', additionalProperties: false, required: ['slot', 'origin', origin === 'upload' ? 'key' : 'asset_id'], properties: { slot: { type: 'string', enum: ['image', 'endImage', 'video', 'audio'] }, origin: { const: origin }, ...(origin === 'upload' ? { key: { type: 'string', maxLength: 200 } } : { asset_id: { type: 'string', format: 'uuid' } }) } })) } },
                        source_key: { type: 'string', maxLength: 200, description: 'Legacy single upload key.' },
                        source_keys: { type: 'array', maxItems: 9, description: 'Legacy uploads, ordered before source_assets. Model slot limits still apply.', items: { oneOf: [{ type: 'string', maxLength: 200 }, { type: 'object', additionalProperties: false, required: ['slot', 'key'], properties: { slot: { enum: ['image', 'endImage', 'video', 'audio'] }, key: { type: 'string', maxLength: 200 } } }] } },
                        source_assets: { type: 'array', maxItems: 9, items: { oneOf: [{ type: 'string', format: 'uuid' }, { type: 'object', additionalProperties: false, required: ['slot', 'asset_id'],
                            properties: { slot: { type: 'string', enum: ['image', 'endImage', 'video', 'audio'] }, asset_id: { type: 'string', format: 'uuid' } } }] } } },
                } } } }, responses: { 200: response('Created or replayed generation'), 400: response('Invalid request'),
                    402: response('Insufficient credits'), 409: response('Price confirmation mismatch or idempotency_conflict'), 429: response('Rate limited') },
            },
        },
        '/generations/{job_id}': { get: {
            operationId: 'getGeneration', summary: 'Read an owned generation',
            parameters: [{ name: 'job_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
            responses: { 200: response('Generation state'), 404: response('Not found') },
        } },
        '/generations/{job_id}/asset': { get: {
            operationId: 'getGenerationAsset', summary: 'Create a short-lived download URL for an owned asset',
            parameters: [{ name: 'job_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
                { name: 'download', in: 'query', schema: { type: 'string', enum: ['1'] } }],
            responses: { 200: response('Presigned asset URL'), 404: response('Not found') },
        } },
        '/webhooks': {
            get: { operationId: 'listWebhooks', summary: 'List this client\'s webhooks and its latest 20 messages (404 until job notifications open)',
                responses: { 200: response('Webhooks and deliveries, without signing secrets'), 404: response('Job notifications not open') } },
            post: {
                operationId: 'createWebhook', summary: 'Register an address for generation.succeeded and generation.failed',
                description: 'At most two per client and account. Only generations this client creates after registering are announced. Store signing_secret: it is returned only here, or when the same idempotency_key and url are sent again.',
                requestBody: { required: true, content: { 'application/json': { schema: {
                    type: 'object', required: ['url', 'idempotency_key'], properties: {
                        url: { type: 'string', format: 'uri', maxLength: 2048, description: 'Public HTTPS address on the default port.' },
                        idempotency_key: { type: 'string', minLength: 8, maxLength: 128 } },
                } } } },
                responses: { 200: response('Already registered with this key'), 201: response('Registered: id, url, created_at and signing_secret'),
                    400: response('Address or key not accepted'), 403: response('Access revoked by the account holder'), 404: response('Job notifications not open'),
                    409: response('webhook_limit or idempotency_conflict'), 429: response('Rate limited') },
            },
        },
        '/webhooks/{webhook_id}': { delete: {
            operationId: 'deleteWebhook', summary: 'Remove a webhook and drop its unsent messages',
            parameters: [{ name: 'webhook_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
            responses: { 200: response('Removed'), 404: response('Not found') },
        } },
        '/publish/brands': { get: { operationId: 'listPublishBrands', summary: 'List Publish brands you can act on (needs the Publish automation switch)', responses: { 200: response('Brands'), 404: response('Publish automation not open') } } },
        '/publish/accounts': { get: { operationId: 'listPublishAccounts', summary: 'List connected social accounts',
            parameters: [{ name: 'brand_id', in: 'query', schema: { type: 'string', format: 'uuid' } }],
            responses: { 200: response('Accounts'), 404: response('Publish automation not open') } } },
        '/publish/posts': {
            get: { operationId: 'listPublishPosts', summary: 'List posts in a window of at most 43 days (Publish Plan)',
                parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['scheduled', 'published', 'failed', 'canceled'] } },
                    { name: 'network', in: 'query', schema: { type: 'string' } },
                    { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' } },
                    { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } },
                    { name: 'brand_id', in: 'query', schema: { type: 'string', format: 'uuid' } }],
                responses: { 200: response('Posts with updated_at'), 402: response('Publish Plan required') } },
            post: { operationId: 'schedulePublishPost', summary: 'Schedule a post at least 10 minutes ahead; never posts immediately (Publish Plan)',
                requestBody: { required: true, content: { 'application/json': { schema: {
                    type: 'object', required: ['scheduled_at', 'account_ids', 'media', 'idempotency_key'],
                    properties: { scheduled_at: { type: 'string', format: 'date-time' }, text: { type: 'string', maxLength: 4000 },
                        account_ids: { type: 'array', items: { type: 'string', format: 'uuid' }, minItems: 1, maxItems: 20 },
                        media: { type: 'array', description: carouselDocumentation(), minItems: 1, maxItems: 10, items: { type: 'object', required: ['media_type'], properties: {
                            media_type: { type: 'string', enum: ['image', 'video'] }, job_id: { type: 'string', format: 'uuid' }, upload_id: { type: 'string', format: 'uuid' } } } },
                        idempotency_key: { type: 'string' }, brand_id: { type: 'string', format: 'uuid' } },
                } } } },
                responses: { 201: response('Scheduled'), 400: response('Invalid request'), 402: response('Publish Plan required'), 404: response('Account or media not found'), 429: response('Rate limited') } },
        },
        '/publish/posts/{post_id}/reschedule': { post: { operationId: 'reschedulePublishPost', summary: 'Move a scheduled post (Publish Plan)',
            parameters: [{ name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
            requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['scheduled_at', 'expected_at'],
                properties: { scheduled_at: { type: 'string', format: 'date-time' }, expected_at: { type: 'string', format: 'date-time' }, brand_id: { type: 'string', format: 'uuid' } } } } } },
            responses: { 200: response('Rescheduled'), 409: response('Post changed or already started') } } },
        '/publish/posts/{post_id}/cancel': { post: { operationId: 'cancelPublishPost', summary: 'Cancel a scheduled post (Publish Plan)',
            parameters: [{ name: 'post_id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
            requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['expected_updated_at'],
                properties: { expected_updated_at: { type: 'string', format: 'date-time' }, brand_id: { type: 'string', format: 'uuid' } } } } } },
            responses: { 200: response('Canceled'), 409: response('Post changed or already started') } } },
        '/publish/analytics': { get: { operationId: 'getPublishAnalytics', summary: 'Analytics summary for one account (Publish Plan)',
            parameters: [{ name: 'account_id', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
                { name: 'from', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
                { name: 'to', in: 'query', required: true, schema: { type: 'string', format: 'date' } }],
            responses: { 200: response('Summary'), 402: response('Publish Plan required') } } },
    },
    webhooks: Object.fromEntries([['generation.succeeded', 'The file is ready; read it with getGenerationAsset'], ['generation.failed', 'The generation did not finish']]
        .map(([event, summary]) => [event, { post: {
            summary, description: 'Delivery is at least once: ignore an id you have already handled. Verify X-Veyrnox-Signature, "v1=" and the hex HMAC-SHA256 of "<X-Veyrnox-Timestamp>.<raw body>" keyed with signing_secret. Any 2xx answer within 5 seconds is success; otherwise up to six attempts are made over about nine hours.',
            security: [],
            requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['id', 'type', 'created_at', 'data'], properties: {
                id: { type: 'string', format: 'uuid' }, type: { const: event }, created_at: { type: 'string', format: 'date-time' },
                data: { type: 'object', required: ['job_id'], properties: { job_id: { type: 'string', format: 'uuid' } } } } } } } },
            responses: { '2XX': { description: 'Received' } },
        } }])),
};
