-- 0748: the ADR-0318 role matrix covers every function that checked users.is_admin alone (ADR-0410).
-- Any administrator, whatever their role and even when frozen, could release evidence, lift holds and read accounts.
-- Definitions are patched in place, as in 0642, because later migrations already changed some of them: restating
-- decide_content_appeal from 0273 would drop the rule that keeps a CSAM Freeze. Nothing else in a body changes. No data is written.
BEGIN;

-- The 0747 matrix plus evidence.release, for owners only. tests/adminRoles.test.mjs compares it with lib/adminPermissions.js.
CREATE OR REPLACE FUNCTION public.admin_role_permissions(p_role TEXT) RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY(SELECT jsonb_array_elements_text(coalesce(
  '{"owner":["users.read","payments","changes.read","affiliates","endpoints","plans.read","plans.write","traffic","support","support.write","roles.write","switches.write","violations","appeals","reports","cinema","webhooks","security","music_voices.review","music_voices.approve","credits.write","evidence.release"],"finance":["payments","affiliates","plans.read"],"support":["users.read","support","support.write","changes.read"],"moderator":["violations","appeals","reports","cinema","music_voices.review"],"viewer":["users.read","payments","changes.read","affiliates","endpoints","plans.read","traffic"]}'::jsonb->p_role,'[]'::jsonb)))
$$;
REVOKE ALL ON FUNCTION public.admin_role_permissions(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_role_permissions(TEXT) TO service_role;

-- 0428, and a frozen or deleted administrator is no administrator. admin_require_permission asks this, so every role check does.
CREATE OR REPLACE FUNCTION public.admin_has_permission(p_auth_id UUID,p_permission TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user UUID; v_role TEXT;
BEGIN
    SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id::text AND is_admin AND frozen_at IS NULL AND deleted_at IS NULL;
    IF v_user IS NULL THEN RAISE EXCEPTION 'not_admin' USING ERRCODE='42501'; END IF;
    SELECT role INTO v_role FROM public.admin_roles WHERE user_id=v_user;
    RETURN coalesce(p_permission = ANY(public.admin_role_permissions(v_role)),false);
END $$;
REVOKE ALL ON FUNCTION public.admin_has_permission(UUID,TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_has_permission(UUID,TEXT) TO service_role;

-- For functions that write. The account and role rows stay locked until the caller's transaction ends, so a demotion or Freeze either
-- committed first and is seen by the second check, or waits; no later lock wait in the caller needs another check.
CREATE OR REPLACE FUNCTION private.admin_lock_permission(p_auth_id TEXT,p_permission TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.admin_require_permission(p_auth_id,p_permission);
    PERFORM 1 FROM public.users u WHERE u.auth_id=p_auth_id FOR SHARE;
    PERFORM 1 FROM public.admin_roles r WHERE r.user_id=(SELECT u.id FROM public.users u WHERE u.auth_id=p_auth_id) FOR SHARE;
    PERFORM public.admin_require_permission(p_auth_id,p_permission);
END $$;
REVOKE ALL ON FUNCTION private.admin_lock_permission(TEXT,TEXT) FROM PUBLIC, anon, authenticated, service_role;

DO $patch$
DECLARE
    -- Each function below raises not_admin exactly once; its guard goes directly after that check.
    c_not_admin CONSTANT TEXT := 'RAISE EXCEPTION ''not_admin'' USING ERRCODE\s*=\s*''42501'';\s*END IF;';
    patch RECORD;
    v_def TEXT;
BEGIN
    FOR patch IN SELECT * FROM (VALUES
        -- A release queues the files for deletion and cannot be undone.
        ('public.release_evidence_hold(text,uuid,text)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'evidence.release');$g$),
        ('public.release_content_hold(text,uuid,text)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'reports');$g$),
        ('public.admin_held_asset(text,uuid)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'reports');$g$),
        ('public.resolve_content_report(text,uuid,text)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'reports');$g$),
        ('public.list_content_reports(text,text,integer)', $g$PERFORM public.admin_require_permission(p_auth_id, 'reports');$g$),
        ('public.disarm_content_scan_monitor(text,text)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'switches.write');$g$),
        ('public.list_content_violations(text,uuid,integer)', $g$PERFORM public.admin_require_permission(p_auth_id, 'violations');$g$),
        ('public.record_content_violation(text,uuid,uuid,text,text,text)', $g$PERFORM public.admin_require_permission(p_auth_id, 'violations');$g$),
        ('public.record_csam_escalation(text,uuid,uuid,text,text)', $g$PERFORM public.admin_require_permission(p_auth_id, 'violations');$g$),
        ('public.list_content_appeals(text,text,integer)', $g$PERFORM public.admin_require_permission(p_auth_id, 'appeals');$g$),
        ('public.decide_content_appeal(text,uuid,text,text,text)', $g$PERFORM public.admin_require_permission(p_auth_id, 'appeals');$g$),
        ('public.music_comment_review_list(text)', $g$PERFORM public.admin_require_permission(p_auth_id, 'reports');$g$),
        ('public.music_song_report_list(text)', $g$PERFORM public.admin_require_permission(p_auth_id, 'reports');$g$),
        ('public.music_album_report_list(text)', $g$PERFORM public.admin_require_permission(p_auth_id, 'reports');$g$),
        ('public.music_comment_review(text,text,jsonb)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'reports');$g$),
        ('public.music_song_report_resolve(text,text,jsonb)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'reports');$g$),
        ('public.music_album_report_resolve(text,text,jsonb)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'reports');$g$),
        ('public.operator_cinema_earnings(text,date)', $g$PERFORM public.admin_require_permission(p_auth_id, 'cinema');$g$),
        -- The violations page finds its account here too.
        ('public.admin_lookup_user(text,text,uuid,uuid)', $g$IF NOT public.admin_has_permission(p_auth_id::uuid, 'violations') THEN
        PERFORM public.admin_require_permission(p_auth_id, 'users.read');
    END IF;$g$),
        ('public.admin_user_ledger(text,uuid,integer)', $g$PERFORM public.admin_require_permission(p_auth_id, 'users.read');$g$),
        ('public.ops_metrics_24h(text)', $g$PERFORM public.admin_require_permission(p_auth_id, 'payments');$g$),
        -- The Endpoints page needs the totals per source and nothing else.
        ('public.admin_webhook_deliveries(text,integer,integer)', $g$IF NOT public.admin_has_permission(p_auth_id::uuid, 'webhooks') THEN
        PERFORM public.admin_require_permission(p_auth_id, 'endpoints');
        v_limit := 0;
    END IF;$g$),
        ('public.admin_security_alerts(text,text,integer)', $g$PERFORM public.admin_require_permission(p_auth_id, 'security');$g$),
        ('public.admin_security_alert_set_status(text,uuid,text,text)', $g$PERFORM private.admin_lock_permission(p_auth_id, 'security');$g$)
    ) AS t(fn, guard)
    LOOP
        v_def := pg_get_functiondef(patch.fn::regprocedure);
        CONTINUE WHEN position(patch.guard IN v_def) > 0;
        IF (SELECT count(*) FROM regexp_matches(v_def, c_not_admin, 'gi')) <> 1 THEN
            RAISE EXCEPTION '0748: expected one not_admin check in %', patch.fn;
        END IF;
        EXECUTE regexp_replace(v_def, '(' || c_not_admin || ')', E'\\1\n    ' || patch.guard, 'i');
    END LOOP;

    FOR patch IN SELECT * FROM (VALUES
        -- Both balances in one order, as in 0747, so two administrators acting on each other cannot deadlock. Then the administrator.
        ('public.record_content_violation(text,uuid,uuid,text,text,text)',
         $o$WHERE b.user_id = p_user_id FOR UPDATE;$o$,
         $n$WHERE b.user_id IN (v_admin.id, p_user_id) ORDER BY b.user_id FOR UPDATE;
    PERFORM private.admin_lock_permission(p_auth_id, 'violations');$n$),
        ('public.record_csam_escalation(text,uuid,uuid,text,text)',
         $o$WHERE b.user_id = p_user_id FOR UPDATE;$o$,
         $n$WHERE b.user_id IN (v_admin.id, p_user_id) ORDER BY b.user_id FOR UPDATE;
    PERFORM private.admin_lock_permission(p_auth_id, 'violations');$n$),
        ('public.decide_content_appeal(text,uuid,text,text,text)',
         $o$WHERE b.user_id = v_appeal.user_id FOR UPDATE;$o$,
         $n$WHERE b.user_id IN (v_admin.id, v_appeal.user_id) ORDER BY b.user_id FOR UPDATE;
    PERFORM private.admin_lock_permission(p_auth_id, 'appeals');$n$),
        -- Reversing unlocks returns credits and refunding a Pass returns money: owner only, like any credit move (ADR-0409).
        ('public.cinema_operator_actor(text,text,bigint)',
         $o$AND u.is_admin IS TRUE AND u.frozen_at IS NULL$o$,
         $n$AND u.is_admin IS TRUE AND u.frozen_at IS NULL AND u.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM public.admin_roles r WHERE r.user_id = u.id AND 'credits.write' = ANY(public.admin_role_permissions(r.role)))$n$),
        ('public.begin_cinema_operator_action(text,text,bigint,uuid,text,uuid,text,uuid)',
         $o$IF v_actor IS NULL THEN RETURN jsonb_build_object('error', 'not_authorized'); END IF;$o$,
         $n$IF v_actor IS NULL THEN RETURN jsonb_build_object('error', 'not_authorized'); END IF;
    PERFORM private.admin_lock_permission(p_auth_id, 'credits.write');$n$),
        -- Cinema administrators are appointed by membership and hold no administrator role (ADR-0049); a closed account is still refused.
        -- The account row stays locked, so a Freeze that commits during the wait is seen.
        ('public.review_cinema_creator(text,text,bigint,uuid,uuid,text,text,uuid)',
         $o$m.role='administrator' AND m.account_status='active' FOR UPDATE OF m;$o$,
         $n$m.role='administrator' AND m.account_status='active' AND u.frozen_at IS NULL AND u.deleted_at IS NULL FOR UPDATE OF m FOR SHARE OF u;$n$),
        ('public.review_cinema_submission(text,text,bigint,uuid,uuid,text,text,text,uuid)',
         $o$m.role = 'administrator' AND m.account_status = 'active' FOR UPDATE OF m;$o$,
         $n$m.role = 'administrator' AND m.account_status = 'active' AND u.frozen_at IS NULL AND u.deleted_at IS NULL FOR UPDATE OF m FOR SHARE OF u;$n$),
        ('public.review_cinema_submission_safe(text,text,bigint,uuid,uuid,text,text,text,uuid)',
         $o$m.role='administrator' AND m.account_status='active' FOR UPDATE OF m;$o$,
         $n$m.role='administrator' AND m.account_status='active' AND u.frozen_at IS NULL AND u.deleted_at IS NULL FOR UPDATE OF m FOR SHARE OF u;$n$),
        ('public.suspend_cinema_title(text,text,bigint,uuid,uuid,text,uuid)',
         $o$m.role = 'administrator' AND m.account_status = 'active' FOR UPDATE OF m;$o$,
         $n$m.role = 'administrator' AND m.account_status = 'active' AND u.frozen_at IS NULL AND u.deleted_at IS NULL FOR UPDATE OF m FOR SHARE OF u;$n$),
        ('public.list_cinema_creator_applications(text,text,bigint)',
         $o$m.role='administrator' AND m.account_status='active')$o$,
         $n$m.role='administrator' AND m.account_status='active' AND u.frozen_at IS NULL AND u.deleted_at IS NULL)$n$),
        ('public.list_cinema_submissions(text,text,bigint)',
         $o$m.role='administrator' AND m.account_status='active')$o$,
         $n$m.role='administrator' AND m.account_status='active' AND u.frozen_at IS NULL AND u.deleted_at IS NULL)$n$),
        ('public.cinema_community_admin(text,text,bigint)',
         $o$AND u.frozen_at IS NULL AND p_aal='aal2'$o$,
         $n$AND u.frozen_at IS NULL AND u.deleted_at IS NULL AND p_aal='aal2'$n$),
        ('public.admin_permissions(uuid)',
         $o$WHERE auth_id=p_auth_id::text AND is_admin;$o$,
         $n$WHERE auth_id=p_auth_id::text AND is_admin AND frozen_at IS NULL AND deleted_at IS NULL;$n$)
    ) AS t(fn, old_text, new_text)
    LOOP
        v_def := pg_get_functiondef(patch.fn::regprocedure);
        CONTINUE WHEN position(patch.new_text IN v_def) > 0;
        IF (length(v_def) - length(replace(v_def, patch.old_text, ''))) <> length(patch.old_text) THEN
            RAISE EXCEPTION '0748: expected one match in %: %', patch.fn, patch.old_text;
        END IF;
        EXECUTE replace(v_def, patch.old_text, patch.new_text);
    END LOOP;
END $patch$;

NOTIFY pgrst, 'reload schema';
COMMIT;
