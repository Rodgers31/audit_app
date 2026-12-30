# County follow report email

The county menu keeps the existing Follow control. Following alone never opts a user into email. The authenticated email setting checks the account's verified email, current Supabase watch row and the exact versioned consent notice. Unfollowing or changing the verified mailbox suppresses pending delivery and requires renewed consent. An explicit opt-out remains available while delivery is paused.

Delivery defaults off. Apply the separately reviewed county follow and erasure schema and deploy the guarded account deletion code to the backend, all public web aliases, and any other supported account-deletion entry point. Set the server-side `COUNTY_FOLLOW_ACCOUNT_ERASURE_ENABLED=true` on the backend and each public web deployment. Verify signed-in export, self-service and admin deletion against the intended hosts before enabling new consent. Only then configure the existing SMTP and Supabase services, an approved `COUNTY_FOLLOW_EMAIL_LAUNCH_DATE` in ISO date form, and `COUNTY_FOLLOW_EMAIL_ENABLED=true`. Use the same launch date for admission and delivery. No scheduler or provider is introduced here.

The erasure flag stays on once county email has been enabled. Pause SMTP and new consent with `COUNTY_FOLLOW_EMAIL_ENABLED=false`. Keep the erasure schema, export, and guarded account deletion routes active across any rollback. Exclude earlier deployment artifacts that can delete Auth users directly from the rollback targets after activation. Only an installation with no county email records or activation history can use the legacy web deletion route.

The trusted report admission command accepts only an exact public source binding. Supply the canonical county entity database ID, exact source document ID, and budget line ID for CoB. For OAG, the native publisher receipt must bind an exact county executive or assembly and publication day. A catalogue-only volume does not establish a publication day. CoB admission uses the existing retained date, source receipt and qualified county report reader. One report can legitimately enter each county's queue independently.

```sh
python -m scripts.county_follow_operations accept --county-id 3 --domain counties_budget --document-id 12 --record-id 34
python -m scripts.county_follow_operations accept --county-id 3 --domain audits --document-id 56
python -m scripts.county_follow_operations deliver
```

The first two commands return a bounded status and queue count. Do not reuse the illustrative IDs. The operator invokes admission only for accepted releases. Replays are idempotent. Earlier reports and same-period corrections do not create deliveries. An earlier accepted pending delivery is suppressed after correction or source withdrawal. A recipient must have opted in before the publisher's local publication day because a day-only receipt cannot establish the order of same-day events.

The delivery command takes one durable claim, rechecks the public report and recipient, then submits through the configured SMTP server. During this send, explicit email opt-out serializes with the preference row. Unfollow and mailbox changes live at a separate provider and are checked immediately before the send. In-flight delivery can already have passed that check when the user unfollows. Definitive transient refusals are retried at most twice. A crash or ambiguous post-submit response becomes a terminal uncertain delivery to avoid a duplicate. The system cannot guarantee inbox delivery or recover a possible lost delivery from an uncertain SMTP response. Do not replay uncertain deliveries automatically.

Before enabling, exercise both report kinds in a disposable copy with a mail sink and verify real provider account/watch scoping and sender acceptance with the approved test account. Keep financial publication and email enablement independent. Stored consent and delivery history are private server-side state.

Account export includes the signed-in owner's county email choices and available delivery history. When an account has county email settings, account deletion places a durable hold before deleting the Auth identity. After Auth confirms deletion, the service removes the owner's preferences and their dependent delivery records. The publisher report remains available. A worker already submitting to SMTP can finish before the hold starts.

If the deletion response is ambiguous or cleanup fails, the service keeps the hold and declines to acknowledge completion. Once Auth returns its `user_not_found` result for the exact original UUID, an authorized operator can finish the local erasure with `python -m scripts.county_follow_operations resume-erasure --account-id UUID`. This command returns a bounded status and leaves live Auth accounts alone. Handle the UUID through the existing private operator process. [Supabase Auth error codes](https://supabase.com/docs/guides/auth/debugging/error-codes)
