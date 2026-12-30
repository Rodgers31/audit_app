# Account registration consent

The application includes the reviewed December 5, 2026 account notice in
English, Kiswahili and Plain English. The separate Auth project switch is off
when its migration is applied. The existing signup and email confirmation path
continues before that migration and while the switch is off. Newsletter intake
and public reading keep their existing behavior.

When the switch is on, the signup form displays the reviewed notice for the
selected language. The applicant must actively declare that they are at least
18 and agree to the account terms. This is a self-declaration. The API issues a
short-lived intent covering that notice and email address. The password stays
on the existing browser-to-Supabase PKCE path. Only the private Auth trigger
can consume the intent and attach its receipt to a new account UUID.
The receipt records the approved notice text, language, hash, policy version
links, server timestamp and acceptance path. The trigger removes the
transport token from Auth metadata.

A signed-in account owner with a confirmed email can voluntarily accept the
same edition with the separate account wording. This action records a new
acceptance timestamp. Account export and deletion remain available without
acceptance. The
authenticated JSON download includes `profile.terms_acceptance` from the
Auth project's private receipt, or null when no receipt exists. Pending
email confirmation and historic client metadata cannot establish acceptance.
Turning off the offer preserves the receipts already recorded.

## Intended Auth project readback

Keep application release, private migration and activation as distinct steps.

1. In the intended Supabase Auth project, compare the project reference with the
   serving application's configured Auth origin. In a read-only transaction,
   check `to_regclass('auth.users')`, `to_regnamespace('auditgava_account_private')`
   and `to_regprocedure('public.auditgava_signup_consent_enabled()')`. The
   initial migration expects `auth.users` and no existing private consent
   schema or consent functions. Investigate any partial installation before
   applying the reviewed file. Confirm email verification, PKCE origin and
   permitted callbacks using the project's actual settings. Include admin,
   invite and any alternative signup modes in the activation review. The
   trigger enforces an intent for new accounts with an email, including direct
   Auth calls.
2. After applying the exact reviewed Auth migration, check that the registration
   table has exactly one row and its `enabled` value is false. Confirm that
   the receipt foreign key targets `auth.users` with delete cascade, that
   `auditgava_signup_intent` is enabled on `auth.users`, and that only
   `service_role` among the API roles can execute the four consent RPCs.
   Confirm PostgREST has reloaded the functions. Both public offer purposes
   should return `{"active":false,"notice":null}` with `private, no-store`.
   Check a controlled existing account's private receipt and export. An
   account with no recorded acceptance yields null.
3. Before activation, verify that the canonical Terms and
   `/terms/2026-12-05` show the same reviewed content and links, and that
   `/privacy` and `/privacy/2026-10-22-sentry-disclosure` show the same
   current policy including the Sentry disclosure. The March Terms and
   October original Privacy archive stay accessible at their old paths.
   Check both intended public domains. Enable only after the intended API
   serves the reviewed notice catalogue and these links resolve.
4. Read back `enabled=true`, the exact three signup digests and policy links,
   and the separate account offers. In the controlled Auth check, an unchecked
   signup and an unbound direct Auth call must create no account or receipt.
   A new applicant who accepts receives one receipt, readable after mailbox
   confirmation. Check that an existing account can still export or delete
   without accepting, and that voluntarily accepting the current edition
   preserves any earlier receipt. If activation is paused, read back both
   offers as inactive and verify that previously recorded receipts are still
   readable. Keep tokens and personal receipt data out of shared logs.
