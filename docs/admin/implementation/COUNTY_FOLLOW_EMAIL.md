# County follow report email

The county menu keeps the existing Follow control. Following alone never opts a user into email. The authenticated email setting checks the account's verified email, current Supabase watch row and the exact versioned consent notice. Unfollowing or changing the verified mailbox suppresses pending delivery and requires renewed consent. An explicit opt-out remains available while delivery is paused.

Delivery defaults off. Deployment requires the separately reviewed county follow schema, the existing backend SMTP and Supabase service configuration, `COUNTY_FOLLOW_EMAIL_ENABLED=true`, and a deliberately approved `COUNTY_FOLLOW_EMAIL_LAUNCH_DATE` in ISO date form. Use the same launch date for admission and delivery. Leave the flag off until the intended host passes the report, consent and mail-sink acceptance. No scheduler or provider is introduced here.

The trusted report admission command accepts only an exact public source binding. Supply the canonical county entity database ID, exact source document ID, and budget line ID for CoB. For OAG, the native publisher receipt must bind an exact county executive or assembly and publication day. A catalogue-only volume does not establish a publication day. CoB admission uses the existing retained date, source receipt and qualified county report reader. One report can legitimately enter each county's queue independently.

```sh
python -m scripts.county_follow_operations accept --county-id 3 --domain counties_budget --document-id 12 --record-id 34
python -m scripts.county_follow_operations accept --county-id 3 --domain audits --document-id 56
python -m scripts.county_follow_operations deliver
```

The first two commands return a bounded status and queue count. Do not reuse the illustrative IDs. The operator invokes admission only for accepted releases. Replays are idempotent. Earlier reports and same-period corrections do not create deliveries. An earlier accepted pending delivery is suppressed after correction or source withdrawal. A recipient must have opted in before the publisher's local publication day because a day-only receipt cannot establish the order of same-day events.

The delivery command takes one durable claim, rechecks the public report and recipient, then submits through the configured SMTP server. During this send, explicit email opt-out serializes with the preference row. Unfollow and mailbox changes live at a separate provider and are checked immediately before the send. In-flight delivery can already have passed that check when the user unfollows. Definitive transient refusals are retried at most twice. A crash or ambiguous post-submit response becomes a terminal uncertain delivery to avoid a duplicate. The system cannot guarantee inbox delivery or recover a possible lost delivery from an uncertain SMTP response. Do not replay uncertain deliveries automatically.

Before enabling, exercise both report kinds in a disposable copy with a mail sink and verify real provider account/watch scoping and sender acceptance with the approved test account. Keep financial publication and email enablement independent. Stored consent and delivery history are private server-side state.
