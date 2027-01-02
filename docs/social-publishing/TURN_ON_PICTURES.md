# Turning on pictures

Pictures are made and shown today, but not saved or sent: the private store is off (`SOCIAL_MEDIA_ENABLED`).
With it off, the admin still draws every picture, Facebook can still get words and a link, and Instagram, which
needs a picture, says "Pictures can't be sent yet".

Only the owner does these, in this order. Nothing in the code does any of them.

1. **Check the store's key.** In Cloudflare, AuditGava account, R2, API tokens: the key for `audit-social-media-v1`
   must still be active and allowed to read and write that one bucket. It was replaced on 20 October 2026. Renew it
   if its end date is near.
2. **Check the store is still private.** Same bucket, Settings: no public address, and the only website allowed is
   `https://www.auditgava.com`, for GET, HEAD and PUT with the headers `content-type` and `if-none-match`.
3. **Turn the store on.** In Render, the backend service, Environment: set `SOCIAL_MEDIA_ENABLED` to `true` and save.
   The four settings it needs (`SOCIAL_MEDIA_R2_ENDPOINT`, `SOCIAL_MEDIA_BUCKET`, `SOCIAL_MEDIA_ACCESS_KEY`,
   `SOCIAL_MEDIA_SECRET_KEY`) were there on 2 November 2026. Render restarts the service by itself.
4. **Save one picture.** In the admin, Posts, Pictures: add one of your own. It should appear under "Yours", and the
   space used should go up by about twice its size, because the store keeps the copy that came in and the checked one.
5. **Then send one.** Only after posting is turned on in Settings, and the part that sends posts is running. Try one
   Instagram post and look at it on Instagram.

To stop: set `SOCIAL_MEDIA_ENABLED` back to `false`. Nothing is deleted, and what is saved stays counted.

## What it holds, and what it never does

- Up to 2 GB in all and 200 MB for each person. A picture may be up to 10 MB, or 8 MB to go out to Facebook or Instagram.
- Facebook or Instagram gets an address that stops working after five minutes.
- An upload that stops halfway is listed on the Pictures page and keeps its space. Nothing clears it by itself, because a
  late copy may still arrive. Clearing one is done by hand, with the steps in
  `implementation/OWNED_MEDIA_WRITE_QUIESCENCE.md`.

## Still open in #490

Automatic deletion and a clean-up timer, a tested restore from backup, how long pictures are kept, and video.
