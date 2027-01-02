# Turning on "Add a report"

The page opens without any of this, and says that the private place for reports isn't set up yet.
Only the owner does these, in this order. Nothing in the code does any of them, and no test needs them.

1. **The database step.** `a70e27010001`, after card 8's `a80e27010001`. It adds one empty private table.
2. **Make the store.** In Cloudflare, R2: a new bucket, such as `audit-added-reports`. Use it for nothing else. Leave
   its public address off and give it no address of its own.
3. **Let only our site send to it.** Same bucket, Settings, CORS policy:

   ```json
   [{
     "AllowedOrigins": ["https://www.auditgava.com"],
     "AllowedMethods": ["PUT"],
     "AllowedHeaders": ["content-type", "if-none-match"],
     "MaxAgeSeconds": 600
   }]
   ```

4. **Make its key.** R2, API tokens: read and write objects, for this one bucket.
5. **Give the server the key.** In Render, the backend service, Environment: `HANDED_IN_R2_ENDPOINT`
   (`https://<account>.r2.cloudflarestorage.com`), `HANDED_IN_R2_BUCKET`, `HANDED_IN_R2_ACCESS_KEY` and
   `HANDED_IN_R2_SECRET_KEY`. Render restarts the service by itself. GitHub gets none of them.
6. **Checks and loads need card 8's key for GitHub** (`GITHUB_RUN_TOKEN`), like "Run it now".

To stop: take the four settings out. Nothing is deleted.

## How a file travels

- The server makes a link for one file of one size. It works once and ends after ten minutes. The browser sends the file
  straight to the store.
- The server then counts its bytes, takes its fingerprint and looks at how it begins and ends. It never opens it.
- When a check or a load is asked for, GitHub is lent a link to read that one file, for 45 minutes. The link is kept in our
  private table and never printed. GitHub takes the fingerprint again before it opens the file.
- A file nobody finished adding is deleted the next time the page is opened, half an hour later or more. One that was put
  on the site is kept, also after its figures were put back.

## Which sources take a file

One list says it: `USES` in `backend/services/handed_in_reports.py`. The pages read it from the server.

## The two files pull request 1305 waits for

They are kept as `handed-in/<fingerprint>/<id>.pdf`, and nothing loads them from the admin. Whoever runs
`backend/scripts/register_fiscal_history.py` downloads each from the bucket in Cloudflare and gives the script its path:
`--reviewed-retained-cob-16252 PDF RECORD` and `--reviewed-retained-cob-16327 PDF RECORD`. `RECORD` is the record of that
file's first download, which the script also checks. Handing in the PDF doesn't make that record.
