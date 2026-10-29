-- Allow the advertised 30,000-character prompt through the durable FAL
-- admission/outbox boundary. JSONB text is measured in UTF-8 bytes here, so
-- reserve the full 4-byte Unicode case plus bounded companion fields.
ALTER TABLE public.fal_dispatch
    DROP CONSTRAINT IF EXISTS fal_dispatch_payload_check;
ALTER TABLE public.fal_dispatch
    ADD CONSTRAINT fal_dispatch_payload_check
    CHECK (jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 262144);

DO $migration$
DECLARE
    current_definition TEXT;
    expanded_definition TEXT;
BEGIN
    SELECT pg_get_functiondef(
        'public.admit_fal_dispatch(uuid,text,text,jsonb,jsonb,text,boolean)'::regprocedure
    ) INTO current_definition;

    expanded_definition := regexp_replace(
        current_definition,
        'octet_length\(\(?p_inputs\)?::text\)[[:space:]]*>[[:space:]]*16384',
        'octet_length(p_inputs::text) > 262144'
    );
    IF expanded_definition = current_definition THEN
        RAISE EXCEPTION 'admit_fal_dispatch inputs boundary was not updated';
    END IF;

    current_definition := expanded_definition;
    expanded_definition := regexp_replace(
        current_definition,
        'octet_length\(\(?p_payload\)?::text\)[[:space:]]*>[[:space:]]*16384',
        'octet_length(p_payload::text) > 262144'
    );
    IF expanded_definition = current_definition THEN
        RAISE EXCEPTION 'admit_fal_dispatch payload boundary was not updated';
    END IF;

    EXECUTE expanded_definition;
END
$migration$;
