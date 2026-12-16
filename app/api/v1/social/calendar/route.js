import { NextResponse } from 'next/server';
import { accountReadLimit } from '../../../../../lib/accountReadLimit.js';
import { calendarEnabled, publishPlansEnabled } from '../../../../../lib/social/publishFeature.js';
import { readPublishEntitlement } from '../../../../../lib/social/publishPlanApi.js';
import { calendarReadUnavailable, ownerCalendarHistory } from '../../../../../lib/social/calendarReadOnly.js';
import { instant, POST_STATUSES, UUID_RE } from '../../../../../lib/social/calendar.js';
import {
    assertPinnedBrand,
    CALENDAR_READ_ROLES,
    mapCalendarRpcError,
    mapCalendarRpcException,
    NO_STORE,
    validateRequestedBrand,
} from '../../../../../lib/social/calendarGuard.js';
const NETWORK_KEYS = new Set(['instagram','facebook','twitter','linkedin','tiktok','youtube','pinterest','threads','bluesky','twitch','gmb']);
import { rpc, envConfig } from '../../../../../packages/db/supabase-client.js';
import { resolveBrand } from '../../../../../lib/social/resolveBrand.js';

export async function GET(req) {
    const authId=req.headers.get('x-veyrnox-auth-id');
    if (!authId || !UUID_RE.test(authId)) return NextResponse.json({error:'not_authenticated'},{status:401,headers:NO_STORE});
    if (!calendarEnabled()) return NextResponse.json({error:'calendar_not_open'},{status:503,headers:NO_STORE});
    const q=new URL(req.url).searchParams;
    const from=q.get('from'),to=q.get('to'),status=q.get('status'),network=q.get('network'),afterAt=q.get('after_at'),afterId=q.get('after_id');
    if (!instant(from) || !instant(to) || Date.parse(to)<=Date.parse(from) || Date.parse(to)-Date.parse(from)>43*86400000
        || (status && !POST_STATUSES.includes(status)) || (network && !NETWORK_KEYS.has(network))
        || (!!afterAt !== !!afterId) || (afterAt && (!instant(afterAt) || !UUID_RE.test(afterId)))) {
        return NextResponse.json({error:'invalid_range'},{status:400,headers:NO_STORE});
    }
    const pinned=validateRequestedBrand(req);
    if (pinned.error) return pinned.error;
    const cfg=envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return NextResponse.json({error:'supabase_not_configured'},{status:503,headers:NO_STORE});
    const brand=await resolveBrand(authId,cfg,'social/calendar:GET',{request:req,allowedRoles:CALENDAR_READ_ROLES});if(brand.error)return brand.error;
    const brandMismatch=assertPinnedBrand(pinned.requestedBrandId,brand);if(brandMismatch)return brandMismatch;
    if (publishPlansEnabled()) {
        try {
            const entitlement=await readPublishEntitlement(brand.rpcAuthId,cfg);
            if(!entitlement)return NextResponse.json({error:'internal'},{status:502,headers:NO_STORE});
            if(entitlement.tier!=='publish')return NextResponse.json({error:'publish_plan_required',feature:'calendar'},{status:402,headers:NO_STORE});
        } catch (err) { return mapCalendarRpcException(err); }
    }
    const limited=await accountReadLimit(authId,cfg,null);
    if(limited){
        // Calendar never returns an unscoped empty 200 for a missing actor.
        if(limited.status===200)return NextResponse.json({error:'not_authenticated'},{status:401,headers:NO_STORE});
        return limited;
    }
    try {
        const result=await rpc('list_social_calendar_v2',{
            p_auth_id:authId,
            p_brand_id:brand.brandId,
            p_expected_owner_auth_id:brand.rpcAuthId,
            p_from:from,
            p_to:to,
            p_status:status||null,
            p_network:network||null,
            p_after_at:afterAt||null,
            p_after_id:afterId||null,
        },cfg);
        const mapped=mapCalendarRpcError(result,{feature:'calendar',validationCodes:['INVALID_RANGE']});
        if(mapped)return mapped;
        if(result.brand_id!==brand.brandId || !CALENDAR_READ_ROLES.includes(result.role) || !Array.isArray(result.posts)) {
            return NextResponse.json({error:'internal'},{status:502,headers:NO_STORE});
        }
        if(result.next!==null && result.next!==undefined && (typeof result.next!=='object' || typeof result.next.at!=='string' || !instant(result.next.at) || typeof result.next.id!=='string' || !UUID_RE.test(result.next.id))) {
            return NextResponse.json({error:'internal'},{status:502,headers:NO_STORE});
        }
        // Avoid '+' in the UTC query cursor while preserving PostgreSQL microseconds.
        const next=result.next ? {...result.next,at:result.next.at.replace(/\+00:00$/, 'Z')} : null;
        return NextResponse.json({brand_id:result.brand_id,role:result.role,posts:result.posts,next},{headers:NO_STORE});
    } catch (err) {
        if (!afterId && calendarReadUnavailable(err)) {
            try {
                const history = await ownerCalendarHistory((name, args) => rpc(name, args, cfg),
                    { authId, brand, from, to, status, network });
                if (history) return NextResponse.json(history, { headers: NO_STORE });
            } catch (readError) { return mapCalendarRpcException(readError); }
        }
        return mapCalendarRpcException(err);
    }
}
