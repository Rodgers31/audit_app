# Newsletter confirmation

The application keeps the existing newsletter intake while
`NEWSLETTER_CONFIRMATION_ENABLED` is false. The proposed notice in English,
Kiswahili and Plain English needs owner approval before the switch is enabled.
It links the existing dated Privacy Policy that includes the Sentry disclosure.
Account signup, voluntary account Terms acceptance and county report email
have independent controls.

In confirmation mode a subscription requires the current notice and a
mailbox confirmation. Repeated submissions and already confirmed subscribers
get the same generic response. An expired link can be followed by a new
subscription request. A revoked subscription stays out of the digest query
and its earlier confirmation link cannot restore it. Existing subscriber rows
without a confirmation receipt remain ineligible for digests. This release
does not contact old subscribers or backfill consent. The existing signed
unsubscribe path remains available.

## Review and enablement

1. Verify the intended application PostgreSQL migration head and apply the
   separately reviewed newsletter receipt migration in the ordered sequence.
   Verify owner access, row-level security and denial for PostgREST access
   roles. Preserve other relation and access contracts in the private schema.
2. Verify cleanup with the existing approved writer release that contains
   the bounded operator. The separate daily workflow waits for the
   `NEWSLETTER_EXPIRY_ENABLED=true` repository variable. It uses the existing
   approved ingestion SHA and exact direct tag, approved application
   database secret and GitHub TLS policy. The workflow admits only scheduled
   runs from canonical main. Before any first hosted write, confirm that the
   migration sequence and release are compatible with the existing nightly
   writer's schema qualification and verify a read-only cleanup receipt.
   Record the first successful application run, then verify regular execution.
   Confirm how protected backup copies expire under the existing retention
   arrangement.
3. Verify the exact dated Privacy Policy and both public aliases. The
   application accepts either AuditGava HTTPS alias as its configured origin
   and emits canonical `https://www.auditgava.com` links. Check the exact
   intended sender, persistent signing key, SMTP STARTTLS and provider
   acceptance with the approved scope. Use settings presence and observed
   results in the receipt without recording the credential values. Keep
   confirmation email link rewriting disabled or verify that it preserves the
   fragment. Confirmation GET is read-only and the button is the write.
4. Once these checks and the copy are approved, explicitly enable versioned
   intake. Verify the three exact offers and a controlled address through
   subscription, no-repeat, confirmation and signed unsubscribe. Keep the
   cleanup schedule independent. If SMTP intake must pause later, preserve
   the confirmation requirement. Returning to the legacy path would restore
   unconfirmed enrollment.

The generic subscription response is a request receipt. A recorded request,
an SMTP acceptance and a confirmed subscription are distinct events. SMTP
acceptance does not establish inbox delivery. An unconfirmed SMTP handoff
keeps its reservation to avoid duplicate mail. After the 24-hour window a
reader can request a new link. The expiry job logs only the number of requests
deleted. Keep subscriber addresses, URLs and link secrets out of operator
receipts.

## Readback and catch-up

Run from the released backend directory with the existing authorized
`DATABASE_URL` supplied through the operator environment. Use the verified
database and session role for that target. The operator opens one authenticated
PostgreSQL connection and refuses a mismatched identity. Remote connections
require certificate and hostname verification.

```sh
python -m scripts.expire_newsletter_confirmations --expected-database postgres --expected-role postgres
python -m scripts.expire_newsletter_confirmations --expected-database postgres --expected-role postgres --apply
```

The first command is read-only. The second deletes one batch of up to 500
unconfirmed requests at least 30 days old, even if confirmation intake is
paused. A live or confirmed request survives. A partial receipt commits the
bounded delete, reports remaining work and exits 2. A later authenticated
operator can repeat the same bounded command to catch up without waiting for
the next schedule. A missing migration or unconfirmed run exits 1. Only
aggregate counts and state appear in the receipt.
