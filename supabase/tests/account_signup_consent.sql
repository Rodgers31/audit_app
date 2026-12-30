-- Run after the consent migration on an owned disposable Auth database.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL plpgsql.check_asserts = on;
SET CONSTRAINTS ALL DEFERRED;

DO $$
DECLARE
    legacy_id uuid := gen_random_uuid();
    new_id uuid := gen_random_uuid();
    fixture_notice jsonb := jsonb_build_object('version', 'test-v1', 'language', 'en',
        'wording', 'Synthetic notice', 'sha256', repeat('a', 64));
    token text;
    receipt jsonb;
BEGIN
    ASSERT NOT has_function_privilege('anon', 'public.auditgava_issue_signup_intent(text,jsonb)', 'execute');
    ASSERT NOT has_function_privilege('authenticated', 'public.auditgava_accept_account_terms(uuid,jsonb)', 'execute');
    ASSERT NOT has_function_privilege('authenticated', 'public.auditgava_read_terms_receipt(uuid)', 'execute');
    ASSERT NOT has_schema_privilege('service_role', 'auditgava_account_private', 'usage');
    ASSERT NOT public.auditgava_signup_consent_enabled();
    ASSERT public.auditgava_issue_signup_intent('test-new@example.com', fixture_notice) IS NULL;

    INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data) VALUES
        (legacy_id, 'test-legacy@example.com', clock_timestamp(), '{"terms_accepted_at":"2022-01-01"}');
    ASSERT public.auditgava_read_terms_receipt(legacy_id) IS NULL;
    UPDATE auditgava_account_private.registration SET enabled = true;

    BEGIN
        INSERT INTO auth.users (id, email) VALUES (new_id, 'test-new@example.com');
        RAISE EXCEPTION 'Missing intent was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    token := public.auditgava_issue_signup_intent('test-new@example.com', fixture_notice);
    UPDATE auditgava_account_private.signup_intents SET expires_at = clock_timestamp() - interval '1 second'
        WHERE digest = sha256(convert_to(token, 'UTF8'));
    BEGIN
        INSERT INTO auth.users (id, email, raw_user_meta_data)
            VALUES (new_id, 'test-new@example.com', jsonb_build_object('auditgava_signup_intent', token));
        RAISE EXCEPTION 'Expired intent was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    token := public.auditgava_issue_signup_intent('test-new@example.com', fixture_notice);
    BEGIN
        INSERT INTO auth.users (id, email, raw_user_meta_data)
            VALUES (new_id, 'test-other@example.com', jsonb_build_object('auditgava_signup_intent', token));
        RAISE EXCEPTION 'Wrong email was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO auth.users (id, email, raw_user_meta_data)
            VALUES (new_id, 'test-new@example.com', jsonb_build_object('auditgava_signup_intent', token));
        RAISE SQLSTATE 'P0999' USING MESSAGE = 'Forced rollback';
    EXCEPTION WHEN SQLSTATE 'P0999' THEN NULL;
    END;
    INSERT INTO auth.users (id, email, raw_user_meta_data)
        VALUES (new_id, 'test-new@example.com', jsonb_build_object('auditgava_signup_intent', token));
    ASSERT NOT (SELECT raw_user_meta_data ? 'auditgava_signup_intent' FROM auth.users WHERE id = new_id);
    UPDATE auth.users SET raw_user_meta_data = jsonb_build_object('auditgava_signup_intent', token, 'display_name', 'Reader')
        WHERE id = new_id;
    ASSERT (SELECT raw_user_meta_data = '{"display_name":"Reader"}'::jsonb FROM auth.users WHERE id = new_id);
    ASSERT public.auditgava_read_terms_receipt(new_id) IS NULL;
    ASSERT public.auditgava_accept_account_terms(new_id, fixture_notice) IS NULL;

    BEGIN
        INSERT INTO auth.users (id, email, raw_user_meta_data)
            VALUES (gen_random_uuid(), 'test-new@example.com', jsonb_build_object('auditgava_signup_intent', token));
        RAISE EXCEPTION 'A consumed intent was replayed';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE auth.users SET email_confirmed_at = clock_timestamp() WHERE id = new_id;
    receipt := public.auditgava_read_terms_receipt(new_id);
    ASSERT receipt ->> 'source' = 'new_account';
    ASSERT receipt -> 'notice' = fixture_notice;
    ASSERT receipt = public.auditgava_accept_account_terms(new_id, fixture_notice);

    receipt := public.auditgava_accept_account_terms(legacy_id, fixture_notice);
    ASSERT receipt ->> 'source' = 'signed_in_account';
    ASSERT receipt = public.auditgava_accept_account_terms(legacy_id, fixture_notice);

    UPDATE auditgava_account_private.registration SET enabled = false;
    ASSERT receipt = public.auditgava_read_terms_receipt(legacy_id);
    DELETE FROM auth.users WHERE id = legacy_id;
    ASSERT NOT EXISTS (SELECT FROM auditgava_account_private.terms_receipts WHERE account_id = legacy_id);
END;
$$;

SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
