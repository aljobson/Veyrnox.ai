-- A debit key belongs to one order (ADR-0374 amendment 5).
--
-- Only the answer to a repeated key changes. Generation and chat keep their own comparison from 0399. Every
-- other reason, also one added later, must repeat the same model, price and inputs; anything else is
-- IDEMPOTENCY_CONFLICT. The rest of the body is 0623's. Same arguments, so the grants stay as they are.
CREATE OR REPLACE FUNCTION private.ledger_debit_for_admission(
    p_user_id uuid,p_idempotency_key text,p_credits integer,p_reason text,p_model_id text,p_inputs jsonb,
    p_limit_per_window integer DEFAULT 0,p_window_seconds integer DEFAULT 60,p_reserved boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
    v_existing uuid; v_current_balance integer; v_free_balance integer; v_free_part integer;
    v_sub_balance integer; v_sub_expires timestamptz; v_sub_cycle integer; v_sub_live integer;
    v_sub_part integer; v_spendable integer; v_new_job_id uuid; v_count integer;
    v_reset_seconds integer; v_hold_until timestamptz;
BEGIN
    IF p_credits IS NULL OR p_credits<=0 THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_CREDITS','message',format('credits must be a positive integer (got %s)',p_credits));
    END IF;
    SELECT balance,free_balance,subscription_balance,subscription_expires_at,subscription_cycle
      INTO v_current_balance,v_free_balance,v_sub_balance,v_sub_expires,v_sub_cycle
      FROM public.credit_balances WHERE user_id=p_user_id FOR UPDATE;
    IF v_current_balance IS NULL THEN
        RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW','message',format('no credit_balances row for user %s',p_user_id));
    END IF;
    v_sub_live:=CASE WHEN v_sub_expires>now() THEN v_sub_balance ELSE 0 END;
    v_spendable:=v_current_balance-(v_sub_balance-v_sub_live);
    SELECT id INTO v_existing FROM public.jobs WHERE user_id=p_user_id AND idempotency_key=p_idempotency_key;
    IF v_existing IS NOT NULL THEN
        IF EXISTS(
            SELECT 1 FROM public.jobs j WHERE j.id=v_existing AND
              (j.model_id IS DISTINCT FROM p_model_id
                OR CASE WHEN p_reason IN ('debit:generation','debit:chat')
                  THEN NOT private.generation_request_matches(j.inputs,p_inputs)
                  ELSE j.credits IS DISTINCT FROM p_credits OR j.inputs IS DISTINCT FROM p_inputs END)
        ) THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
        RETURN jsonb_build_object('ok',true,'job_id',v_existing,'idempotent',true,'balance_after',v_spendable);
    END IF;
    IF private.fal_admission_paused(p_model_id,p_reserved) THEN
        RETURN jsonb_build_object('ok',false,'code','PROVIDER_ADMISSION_PAUSED','retry_after_seconds',60);
    END IF;
    IF EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_user_id AND u.frozen_at IS NOT NULL) THEN
        RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN');
    END IF;
    SELECT u.hold_until INTO v_hold_until FROM public.users u WHERE u.id=p_user_id AND u.hold_until>now();
    IF v_hold_until IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'code','ACCOUNT_ON_HOLD','hold_until',v_hold_until);
    END IF;
    IF p_limit_per_window IS NOT NULL AND p_limit_per_window>0 THEN
        SELECT count(*) INTO v_count FROM public.jobs
         WHERE user_id=p_user_id AND model_id<>'editor-manual-commit'
           AND created_at>now()-make_interval(secs=>p_window_seconds);
        IF v_count>=p_limit_per_window THEN
            SELECT greatest(1,ceil(extract(epoch FROM (min(created_at)+make_interval(secs=>p_window_seconds)-now()))))::integer
              INTO v_reset_seconds FROM public.jobs
             WHERE user_id=p_user_id AND model_id<>'editor-manual-commit'
               AND created_at>now()-make_interval(secs=>p_window_seconds);
            RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','count',v_count,'limit',p_limit_per_window,
              'retry_after_seconds',coalesce(v_reset_seconds,p_window_seconds));
        END IF;
    END IF;
    IF v_spendable<p_credits THEN
        RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE',
          'message',format('insufficient balance: have %s, need %s',v_spendable,p_credits),'balance',v_spendable);
    END IF;
    BEGIN
        INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,inputs,state)
          VALUES(p_user_id,p_idempotency_key,p_model_id,p_credits,p_inputs,'DEBITED') RETURNING id INTO v_new_job_id;
    EXCEPTION WHEN unique_violation THEN
        SELECT id INTO v_existing FROM public.jobs WHERE user_id=p_user_id AND idempotency_key=p_idempotency_key;
        IF EXISTS(
            SELECT 1 FROM public.jobs j WHERE j.id=v_existing AND
              (j.model_id IS DISTINCT FROM p_model_id
                OR CASE WHEN p_reason IN ('debit:generation','debit:chat')
                  THEN NOT private.generation_request_matches(j.inputs,p_inputs)
                  ELSE j.credits IS DISTINCT FROM p_credits OR j.inputs IS DISTINCT FROM p_inputs END)
        ) THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
        RETURN jsonb_build_object('ok',true,'job_id',v_existing,'idempotent',true,'balance_after',v_spendable);
    END;
    v_sub_part:=least(v_sub_live,p_credits);
    v_free_part:=least(v_free_balance,p_credits-v_sub_part);
    INSERT INTO public.ledger_entries(user_id,delta,free_delta,subscription_delta,subscription_cycle,reason,job_id)
      VALUES(p_user_id,-p_credits,-v_free_part,-v_sub_part,CASE WHEN v_sub_part>0 THEN v_sub_cycle END,p_reason,v_new_job_id);
    UPDATE public.credit_balances SET balance=balance-p_credits,free_balance=free_balance-v_free_part,
      subscription_balance=subscription_balance-v_sub_part,updated_at=now() WHERE user_id=p_user_id;
    RETURN jsonb_build_object('ok',true,'job_id',v_new_job_id,'idempotent',false,'balance_after',v_spendable-p_credits);
END $$;

-- The free daily song (0601, switched off) finds its own repeat before it books. A key that already has a job
-- here belongs to another order.
CREATE OR REPLACE FUNCTION private.music_admit_daily_free_job(
 p_user UUID,p_key TEXT,p_model TEXT,p_inputs JSONB,p_quote UUID,p_day DATE
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE existing UUID; job UUID; spendable INTEGER; hold_until TIMESTAMPTZ;
BEGIN
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO spendable
    FROM public.credit_balances WHERE user_id=p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
  SELECT id INTO existing FROM public.jobs WHERE user_id=p_user AND idempotency_key=p_key;
  IF existing IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  IF private.fal_admission_paused(p_model,false) THEN
    RETURN jsonb_build_object('ok',false,'code','PROVIDER_ADMISSION_PAUSED','retry_after_seconds',60); END IF;
  IF NOT private.music_daily_allowance_eligible(p_user) THEN
    SELECT u.hold_until INTO hold_until FROM public.users u WHERE u.id=p_user AND u.hold_until>now();
    RETURN jsonb_build_object('ok',false,'code',CASE WHEN hold_until IS NULL THEN 'ACCOUNT_FROZEN' ELSE 'ACCOUNT_ON_HOLD' END,
      'hold_until',hold_until); END IF;
  INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,inputs,state,free_allowance)
    VALUES(p_user,p_key,p_model,0,p_inputs,'DEBITED',true) RETURNING id INTO job;
  INSERT INTO public.music_daily_allowance_claims(job_id,quote_id,user_id,idempotency_key,model_id,day,state)
    VALUES(job,p_quote,p_user,p_key,p_model,p_day,'TAKEN');
  RETURN jsonb_build_object('ok',true,'job_id',job,'idempotent',false,'balance_after',spendable);
END $$;
