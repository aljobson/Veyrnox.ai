-- Run on an isolated full migration replay with psql -v ON_ERROR_STOP=1.
BEGIN;
SET LOCAL plpgsql.check_asserts=on;
DO $test$
DECLARE
    owner_auth UUID := gen_random_uuid(); creator_auth UUID := gen_random_uuid(); friend_auth UUID := gen_random_uuid();
    creator UUID; buyer UUID; sub UUID; pack UUID; receipt JSONB; report JSONB; res JSONB;
    invoice TEXT := 'in_'||replace(gen_random_uuid()::text,'-','');
    mail TEXT := creator_auth::text||'@test.invalid';
    transfer TEXT := 'transfer-'||gen_random_uuid();
    variant TEXT := '1783490123';
    pack_name TEXT := 'af-'||left(creator_auth::text,8);
BEGIN
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
        (owner_auth,owner_auth||'@test.invalid',now()),(creator_auth,mail,now()),(friend_auth,friend_auth||'@test.invalid',now());
    UPDATE public.users SET is_admin=true WHERE auth_id=owner_auth::text;
    INSERT INTO public.admin_roles(user_id,role) SELECT id,'owner' FROM public.users WHERE auth_id=owner_auth::text;
    SELECT id INTO creator FROM public.users WHERE auth_id=creator_auth::text;
    SELECT id INTO buyer FROM public.users WHERE auth_id=friend_auth::text;
    BEGIN
        PERFORM public.admin_affiliate_change(owner_auth,'enroll',mail,NULL,1250,NULL,NULL,NULL,'test','enroll-01','aal2',now()-interval '6 minutes');
        RAISE EXCEPTION 'stale MFA accepted';
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='mfa_required'; END;
    res := public.admin_affiliate_change(owner_auth,'enroll',mail,NULL,1250,NULL,NULL,NULL,'test','enroll-01','aal2',clock_timestamp());
    ASSERT (res->>'ok')::boolean AND res->>'creator'=creator::text;
    ASSERT NOT EXISTS (SELECT 1 FROM public.admin_mutation_receipts
        WHERE idem_key='enroll-01' AND strpos(request::text,mail)>0);
    ASSERT public.admin_affiliate_change(owner_auth,'enroll',mail,NULL,1250,NULL,NULL,NULL,'test','enroll-01','aal2',now())=res;
    res := public.attach_referral(friend_auth::text, (SELECT code FROM public.referral_codes WHERE user_id=creator));
    ASSERT (res->>'attached')::boolean;
    UPDATE public.referrals SET created_at=now()-interval '60 days' WHERE referee_user_id=buyer;
    UPDATE private.affiliate_rates SET effective_at=now()-interval '40 days' WHERE user_id=creator;

    INSERT INTO public.credit_packs(id,sales_channel,credits,price_usd_cents,variant_id,active)
        VALUES(pack_name,'web',100,1000,variant,true);
    res := public.create_pending_top_up(friend_auth::text,pack_name,'example-pack','2026-09-13',10,600);
    pack := (res->>'top_up_id')::uuid;
    res := public.credit_top_up(pack,'1834912845',1000,'USD',variant);
    ASSERT (res->>'ok')::boolean, res::text;
    UPDATE public.top_ups SET credited_at=now()-interval '20 days' WHERE id=pack;
    res := public.admin_affiliate_change(owner_auth,'rate',NULL,creator,2000,1250,NULL,NULL,'test','new-rate','aal2',clock_timestamp());
    ASSERT (res->>'ok')::boolean;
    UPDATE private.affiliate_rates SET effective_at=now()-interval '10 days' WHERE user_id=creator AND rate_bps=2000;
    INSERT INTO public.credit_subscriptions(user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status)
        VALUES(buyer,'starter-monthly','example-sub',1900,10,'test','active') RETURNING id INTO sub;
    INSERT INTO public.credit_subscription_events(subscription_id,stripe_event_id,type,status,detail,occurred_at)
        SELECT sub,'evt_'||replace(gen_random_uuid()::text,'-',''),'invoice.paid','granted',d,now()-n*interval '1 day'
        FROM (VALUES (invoice,5),(invoice,4),(invoice||'old',45),(invoice||'renewal',1)) t(d,n);
    report := public.admin_affiliate_dashboard(owner_auth::text,30,50,creator);
    ASSERT jsonb_array_length(report->'rows')=3, report::text;
    ASSERT report->'creators' @> jsonb_build_array(jsonb_build_object('user_id',creator,'orders',3,
        'balance_cents',125,'pending_cents',760,'net_cents',4800)), report::text;
    res := public.admin_affiliate_change(owner_auth,'payout',NULL,creator,NULL,NULL,126,transfer,'test','pay-high','aal2',now());
    ASSERT res->>'code'='insufficient_commission';
    receipt := public.admin_affiliate_change(owner_auth,'payout',NULL,creator,NULL,NULL,100,transfer,'test','pay-test','aal2',now());
    ASSERT (receipt->>'ok')::boolean;
    ASSERT EXISTS (SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
        AND classid=427 AND objid=0 AND objsubid=2 AND mode='ExclusiveLock' AND granted);
    ASSERT public.admin_affiliate_change(owner_auth,'payout',NULL,creator,NULL,NULL,100,transfer||'-2','test','second-pay','aal2',now())->>'code'='insufficient_commission';
    ASSERT public.admin_affiliate_change(owner_auth,'payout',NULL,creator,NULL,NULL,100,transfer,'test','pay-test','aal2',now())=receipt;
    ASSERT public.admin_affiliate_change(owner_auth,'payout',NULL,creator,NULL,NULL,10,transfer,'test','pay-test','aal2',now())->>'code'='idempotency_key_reused';
    ASSERT public.admin_affiliate_change(owner_auth,'payout',NULL,creator,NULL,NULL,10,transfer,'test','pay-again','aal2',now())->>'code'='duplicate_payout';
    report := public.admin_affiliate_dashboard(owner_auth::text,7,50,creator,0,'payouts');
    ASSERT jsonb_array_length(report->'rows')=1 AND report#>>'{rows,0,reference}'=transfer;
    -- A signed-in creator sees only their own financial projection. Even an
    -- owner gets no creator data through this endpoint without membership.
    ASSERT NOT has_function_privilege('anon','public.creator_affiliate_dashboard(text,text,integer)','EXECUTE');
    ASSERT NOT has_function_privilege('authenticated','public.creator_affiliate_dashboard(text,text,integer)','EXECUTE');
    ASSERT has_function_privilege('service_role','public.creator_affiliate_dashboard(text,text,integer)','EXECUTE');
    ASSERT public.creator_affiliate_dashboard(owner_auth::text)='{"enrolled":false}'::jsonb;
    ASSERT public.creator_affiliate_dashboard(friend_auth::text)='{"enrolled":false}'::jsonb;
    ASSERT public.creator_affiliate_dashboard(creator_auth::text,'membership')='{"enrolled":true}'::jsonb;
    report := public.creator_affiliate_dashboard(creator_auth::text);
    ASSERT report @> '{"rate_bps":2000,"referrals":1,"orders":3,"net_cents":4800,"paid_cents":100,"pending_cents":760,"balance_cents":25,"has_more":false}';
    ASSERT report->>'code'=(SELECT code FROM public.referral_codes WHERE user_id=creator);
    ASSERT jsonb_array_length(report->'months')=6 AND jsonb_array_length(report->'rows')=3;
    ASSERT (SELECT sum((m->>'commission_cents')::int) FROM jsonb_array_elements(report->'months') m)=885;
    ASSERT report#>>'{rows,2,kind}'='pack' AND report#>>'{rows,2,rate_bps}'='1250';
    ASSERT report#>>'{rows,0,kind}'='subscription' AND report#>>'{rows,0,rate_bps}'='2000';
    ASSERT strpos(report::text,buyer::text)=0 AND strpos(report::text,creator::text)=0 AND strpos(report::text,mail)=0;
    report := public.creator_affiliate_dashboard(creator_auth::text,'payments');
    ASSERT jsonb_array_length(report->'rows')=1 AND report#>>'{rows,0,amount_cents}'='100';
    ASSERT NOT (report#>'{rows,0}') ?| ARRAY['id','reference','actor_id','user_id'] AND strpos(report::text,transfer)=0;
    -- Second enrolled account has a different code and no transactions.
    res := public.admin_affiliate_change(owner_auth,'enroll',friend_auth||'@test.invalid',NULL,500,NULL,NULL,NULL,'test','enroll-02','aal2',clock_timestamp());
    ASSERT (res->>'ok')::boolean;
    report := public.creator_affiliate_dashboard(friend_auth::text,'payments');
    ASSERT report @> '{"enrolled":true,"paid_cents":0,"orders":0,"rate_bps":500}' AND report->'rows'='[]'::jsonb;
    ASSERT public.creator_affiliate_dashboard(friend_auth::text)->'rows'='[]'::jsonb;
    ASSERT report->>'code'<>(SELECT code FROM public.referral_codes WHERE user_id=creator);
    PERFORM public.apply_top_up_refund('1834912845',500,1000);
    ASSERT (SELECT balance_cents FROM private.affiliate_balances WHERE user_id=creator)=-37;
    PERFORM public.apply_top_up_refund('1834912845',1000,1000);
    ASSERT (SELECT balance_cents FROM private.affiliate_balances WHERE user_id=creator)=-100;
    INSERT INTO public.credit_subscription_events(subscription_id,stripe_event_id,type,status,detail,occurred_at)
        VALUES(sub,'evt_'||replace(gen_random_uuid()::text,'-',''),'invoice.partially_refunded','reversed',invoice,now());
    ASSERT (SELECT pending_cents FROM private.affiliate_balances WHERE user_id=creator)=380;
    ASSERT (SELECT count(*) FROM private.affiliate_sales WHERE affiliate_sales.creator=(SELECT id FROM public.users WHERE auth_id=creator_auth::text) AND state='review')=1;
    INSERT INTO public.credit_subscriptions(user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,
        ended_at,store_channel,store_original_transaction_id)
        VALUES(buyer,'starter-monthly','store-sub',1900,10,'test','ended',now(),'ios',gen_random_uuid()::text) RETURNING id INTO sub;
    INSERT INTO public.credit_subscription_events(subscription_id,stripe_event_id,type,status,detail,occurred_at)
        VALUES(sub,'rc_'||replace(gen_random_uuid()::text,'-',''),'renewal','granted','store-1',now()-interval '2 days');
    ASSERT (SELECT store_orders=1 AND pending_cents=380 FROM private.affiliate_balances WHERE user_id=creator);
    res := public.admin_affiliate_change(owner_auth,'rate',NULL,creator,0,2000,NULL,NULL,'test','pause-01','aal2',now());
    ASSERT (res->>'ok')::boolean;
    ASSERT (SELECT rate_bps=0 AND pending_cents=380 FROM private.affiliate_balances WHERE user_id=creator);
    report := public.creator_affiliate_dashboard(creator_auth::text);
    ASSERT report @> '{"rate_bps":0,"store_orders":1,"balance_cents":-100,"pending_cents":380,"paid_cents":100}';
    ASSERT report->'rows' @> '[{"state":"store","gross_cents":null,"commission_cents":0},{"state":"review","commission_cents":0}]';
    INSERT INTO private.affiliate_payouts(user_id,amount_cents,reference,actor_id)
        SELECT creator,1,transfer||'-'||g,id FROM public.users CROSS JOIN generate_series(1,15) g WHERE auth_id=owner_auth::text;
    report := public.creator_affiliate_dashboard(creator_auth::text,'payments',0);
    ASSERT jsonb_array_length(report->'rows')=15 AND (report->>'has_more')::boolean;
    report := public.creator_affiliate_dashboard(creator_auth::text,'payments',1);
    ASSERT jsonb_array_length(report->'rows')=1 AND NOT (report->>'has_more')::boolean;
    UPDATE public.users SET frozen_at=now() WHERE id=creator;
    ASSERT public.creator_affiliate_dashboard(creator_auth::text)='{"enrolled":false}'::jsonb;
    UPDATE public.admin_roles SET role='finance' WHERE user_id=(SELECT id FROM public.users WHERE auth_id=owner_auth::text);
    PERFORM public.admin_affiliate_dashboard(owner_auth::text,30,50);
    BEGIN
        PERFORM public.admin_affiliate_change(owner_auth,'rate',NULL,creator,0,2000,NULL,NULL,'test','deny-test','aal2',now());
        RAISE EXCEPTION 'finance write allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
        PERFORM public.admin_affiliate_dashboard(friend_auth::text,30,50);
        RAISE EXCEPTION 'customer read allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
