import { NextResponse } from 'next/server';
import { calendarEnabled, publishPlansEnabled } from '../../../../../../../lib/social/publishFeature.js';
import { readPublishEntitlement } from '../../../../../../../lib/social/publishPlanApi.js';
import { socialPostWriteLimit } from '../../../../../../../lib/socialPostWriteLimit.js';
import { instant, UUID_RE } from '../../../../../../../lib/social/calendar.js';
import { schedulableInstant } from '../../../../../../../lib/social/scheduleLimit.js';
import {
    assertPinnedBrand,
    CALENDAR_WRITE_ROLES,
    mapCalendarRpcError,
    mapCalendarRpcException,
    NO_STORE,
    validateRequestedBrand,
} from '../../../../../../../lib/social/calendarGuard.js';
import { resolveBrand } from '../../../../../../../lib/social/resolveBrand.js';
import { rpc, envConfig } from '../../../../../../../packages/db/supabase-client.js';
import { readBody } from '../../../../../../../lib/social/readBody.js';

export async function PATCH(req,{params}) {
    const authId=req.headers.get('x-veyrnox-auth-id');
    if(!authId||!UUID_RE.test(authId))return NextResponse.json({error:'not_authenticated'},{status:401,headers:NO_STORE});
    if(!calendarEnabled())return NextResponse.json({error:'calendar_not_open'},{status:503,headers:NO_STORE});
    const {id}=await params;
    if(!UUID_RE.test(id||''))return NextResponse.json({error:'invalid_post_id'},{status:400,headers:NO_STORE});
    let body;try{body=await readBody(req);}catch{return NextResponse.json({error:'invalid_body'},{status:400,headers:NO_STORE});}
    if(!schedulableInstant(body?.scheduledAt)||Date.parse(body.scheduledAt)<=Date.now()||!instant(body?.expectedAt))return NextResponse.json({error:'invalid_schedule'},{status:400,headers:NO_STORE});
    const pinned=validateRequestedBrand(req);
    if(pinned.error)return pinned.error;
    const cfg=envConfig();
    if(!cfg.supabaseUrl||!cfg.serviceRoleKey)return NextResponse.json({error:'supabase_not_configured'},{status:503,headers:NO_STORE});
    const brand=await resolveBrand(authId,cfg,'api/v1/social/posts/[id]/schedule:PATCH',{request:req,allowedRoles:CALENDAR_WRITE_ROLES});
    if(brand.error)return brand.error;
    const brandMismatch=assertPinnedBrand(pinned.requestedBrandId,brand);if(brandMismatch)return brandMismatch;
    if(publishPlansEnabled()){
        try{
            const entitlement=await readPublishEntitlement(brand.rpcAuthId,cfg);
            if(!entitlement)return NextResponse.json({error:'internal'},{status:502,headers:NO_STORE});
            if(entitlement.tier!=='publish')return NextResponse.json({error:'publish_plan_required',feature:'scheduling'},{status:402,headers:NO_STORE});
        }catch(err){return mapCalendarRpcException(err);}
    }
    const limited=await socialPostWriteLimit(authId,cfg);if(limited)return limited;
    try{
        const result=await rpc('reschedule_social_post_v2',{
            p_auth_id:authId,
            p_brand_id:brand.brandId,
            p_expected_owner_auth_id:brand.rpcAuthId,
            p_post_id:id,
            p_expected_at:body.expectedAt,
            p_scheduled_at:body.scheduledAt,
        },cfg);
        const mapped=mapCalendarRpcError(result,{
            feature:'scheduling',
            notFoundCodes:['POST_NOT_FOUND'],
            conflictCodes:['POST_STARTED','SCHEDULE_CHANGED','POST_BUSY'],
            validationCodes:['INVALID_SCHEDULE'],
        });
        if(mapped)return mapped;
        if(typeof result.scheduled_at!=='string'||typeof result.idempotent!=='boolean'){
            return NextResponse.json({error:'internal'},{status:502,headers:NO_STORE});
        }
        return NextResponse.json({scheduled_at:result.scheduled_at,idempotent:result.idempotent},{headers:NO_STORE});
    }catch(err){return mapCalendarRpcException(err);}
}
