-- Apply only to the reviewed Supabase Auth project. This creates no active notice.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';

CREATE SCHEMA auditgava_account_private;
REVOKE ALL ON SCHEMA auditgava_account_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE auditgava_account_private.registration (
    singleton boolean PRIMARY KEY CHECK (singleton),
    enabled boolean NOT NULL DEFAULT false
);
INSERT INTO auditgava_account_private.registration (singleton) VALUES (true);

CREATE TABLE auditgava_account_private.signup_intents (
    digest bytea PRIMARY KEY,
    email_binding bytea NOT NULL,
    notice jsonb NOT NULL,
    accepted_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX signup_intents_expiry ON auditgava_account_private.signup_intents (expires_at);

CREATE TABLE auditgava_account_private.terms_receipts (
    account_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE
        DEFERRABLE INITIALLY DEFERRED,
    notice_version text NOT NULL,
    notice jsonb NOT NULL,
    accepted_at timestamptz NOT NULL,
    source text NOT NULL CHECK (source IN ('new_account', 'signed_in_account')),
    PRIMARY KEY (account_id, notice_version)
);

ALTER TABLE auditgava_account_private.registration ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditgava_account_private.signup_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditgava_account_private.terms_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA auditgava_account_private
    FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.auditgava_signup_consent_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT enabled FROM auditgava_account_private.registration WHERE singleton;
$$;

CREATE FUNCTION auditgava_account_private.check_notice(notice jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $$
BEGIN
    IF jsonb_typeof(notice) IS DISTINCT FROM 'object'
       OR pg_column_size(notice) > 16000
       OR (notice ->> 'version' ~ '^[A-Za-z0-9._-]{1,80}$') IS NOT TRUE
       OR (notice ->> 'language' IN ('en', 'sw', 'plain')) IS NOT TRUE
       OR (notice ->> 'sha256' ~ '^[0-9a-f]{64}$') IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid registration notice' USING ERRCODE = '22023';
    END IF;
END;
$$;

CREATE FUNCTION public.auditgava_issue_signup_intent(p_email text, p_notice jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    token text;
    observed_at timestamptz := clock_timestamp();
BEGIN
    IF NOT public.auditgava_signup_consent_enabled() THEN RETURN NULL; END IF;
    PERFORM auditgava_account_private.check_notice(p_notice);
    IF p_email IS NULL OR length(p_email) NOT BETWEEN 3 AND 254 THEN
        RAISE EXCEPTION 'Invalid registration identity' USING ERRCODE = '22023';
    END IF;
    DELETE FROM auditgava_account_private.signup_intents
    WHERE digest IN (
        SELECT digest FROM auditgava_account_private.signup_intents
        WHERE expires_at <= observed_at ORDER BY expires_at LIMIT 100
        FOR UPDATE SKIP LOCKED
    );
    token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    INSERT INTO auditgava_account_private.signup_intents
        (digest, email_binding, notice, accepted_at, expires_at)
    VALUES (sha256(convert_to(token, 'UTF8')),
            sha256(convert_to(token || ':' || lower(p_email), 'UTF8')), p_notice,
            observed_at, observed_at + interval '10 minutes');
    RETURN token;
END;
$$;

CREATE FUNCTION auditgava_account_private.bind_signup_intent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    token text := NEW.raw_user_meta_data ->> 'auditgava_signup_intent';
    intent auditgava_account_private.signup_intents%ROWTYPE;
BEGIN
    -- Each accepted intent may bind to one newly inserted Auth subject.
    -- GoTrue can write its in-memory metadata again during signup or resend.
    -- Strip the transport value on those writes as well.
    NEW.raw_user_meta_data := NEW.raw_user_meta_data - 'auditgava_signup_intent';
    IF TG_OP <> 'INSERT' OR NOT public.auditgava_signup_consent_enabled() OR NEW.email IS NULL
       OR NEW.email = '' THEN
        RETURN NEW;
    END IF;
    IF (token ~ '^[0-9a-f]{64}$') IS NOT TRUE THEN
        RAISE EXCEPTION 'Registration agreement required' USING ERRCODE = '23514';
    END IF;
    DELETE FROM auditgava_account_private.signup_intents
    WHERE digest = sha256(convert_to(token, 'UTF8'))
      AND email_binding = sha256(convert_to(token || ':' || lower(NEW.email), 'UTF8'))
      AND expires_at > clock_timestamp()
    RETURNING * INTO intent;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Registration agreement required' USING ERRCODE = '23514';
    END IF;
    INSERT INTO auditgava_account_private.terms_receipts
        (account_id, notice_version, notice, accepted_at, source)
    VALUES (NEW.id, intent.notice ->> 'version', intent.notice, intent.accepted_at, 'new_account');
    RETURN NEW;
END;
$$;

CREATE TRIGGER auditgava_signup_intent
    BEFORE INSERT OR UPDATE OF raw_user_meta_data ON auth.users
    FOR EACH ROW EXECUTE FUNCTION auditgava_account_private.bind_signup_intent();

CREATE FUNCTION public.auditgava_read_terms_receipt(p_account_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT jsonb_build_object('schema_version', 1, 'accepted_at', receipt.accepted_at,
                              'source', receipt.source, 'notice', receipt.notice)
    FROM auditgava_account_private.terms_receipts AS receipt
    JOIN auth.users AS account ON account.id = receipt.account_id
    WHERE receipt.account_id = p_account_id AND account.email_confirmed_at IS NOT NULL
    ORDER BY receipt.accepted_at DESC, receipt.notice_version DESC
    LIMIT 1;
$$;

CREATE FUNCTION public.auditgava_accept_account_terms(p_account_id uuid, p_notice jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NOT public.auditgava_signup_consent_enabled() THEN RETURN NULL; END IF;
    PERFORM auditgava_account_private.check_notice(p_notice);
    IF NOT EXISTS (
        SELECT FROM auth.users WHERE id = p_account_id AND email_confirmed_at IS NOT NULL
        FOR SHARE
    ) THEN RETURN NULL; END IF;
    INSERT INTO auditgava_account_private.terms_receipts
        (account_id, notice_version, notice, accepted_at, source)
    VALUES (p_account_id, p_notice ->> 'version', p_notice, clock_timestamp(), 'signed_in_account')
    ON CONFLICT (account_id, notice_version) DO NOTHING;
    RETURN public.auditgava_read_terms_receipt(p_account_id);
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA auditgava_account_private
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.auditgava_signup_consent_enabled(),
    public.auditgava_issue_signup_intent(text, jsonb),
    public.auditgava_read_terms_receipt(uuid),
    public.auditgava_accept_account_terms(uuid, jsonb)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.auditgava_signup_consent_enabled(),
    public.auditgava_issue_signup_intent(text, jsonb),
    public.auditgava_read_terms_receipt(uuid),
    public.auditgava_accept_account_terms(uuid, jsonb)
    TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
