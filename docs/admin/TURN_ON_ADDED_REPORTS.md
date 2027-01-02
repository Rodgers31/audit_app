# Turning on "New reports"

Three changes go live together: adding a report (card 7), reading new reports and putting them on the site (card 11), and
the page the owner does it from (card 12). One without the others would leave a page with nothing behind it, or a report
nobody can put on the site. They come after run any source (card 8), because GitHub reads a report as a run.

The page opens before any of this is done. It says that the database or the private place for reports isn't ready yet,
Today says "We can't tell right now" beside New reports, and so does the morning email. None of them says 0.
Only the owner does these, in this order. Nothing in the code does any of them, and no test needs them.

1. **The database steps**, in this order. Each adds private tables and changes nothing that is there.
   1. `a80e27010001`: runs (card 8). It comes after `c9e101010001`.
   2. `a70e27010001`: reports that were added (card 7). One table.
   3. `b11e27020001`: new reports (card 11). Do this one before the server with card 11 and 12 goes live: until it is done,
      the morning email says each day that it can't tell if a new report is waiting.

   Then release the server, and then the website. Until the server is out, the website says it can't tell.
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
6. **Reading a report needs card 8's key for GitHub** (`GITHUB_RUN_TOKEN`), like "Run it now".
7. **The pages change at once only with `REVALIDATE_SECRET`.** The server in Render and the website in Vercel need the same
   one. Without it a report still goes on the site, and the admin says that some pages show the old figures for up to a day.
8. **Look before the first press.** Open `/admin/data/new-reports`. The public pages are the same as before: nothing that
   was added or read shows until the owner presses "Put it on the site", and "Put the old figures back" undoes it.

To stop adding: take the four `HANDED_IN_…` settings out. Nothing is deleted, and reports our computer finds itself go on.

## How a file travels

- The server makes a link for one file of one size. It works once and ends after ten minutes. The browser sends the file
  straight to the store.
- The server then counts its bytes, takes its fingerprint and looks at how it begins and ends. It never opens it.
- As soon as it has arrived, the page asks for it to be read. GitHub is lent a link to that one file, for 45 minutes. The
  link is kept in our private table and never printed. GitHub takes the fingerprint again before it opens the file.
- Once it is read, it waits for the owner like any other new report. Nothing of it is on the site until they say so.
- The owner can throw away a file they added, and what was read from it, until it has been on the site.
- A file nobody finished adding is deleted the next time the page is opened, half an hour later or more. One that was put
  on the site is kept, also after its figures were put back.

## Which reports can be added

Every county and national report of the Controller of Budget, for a full year or part of one. Today and a source's page
offer it only while a newer report than ours is out and their site keeps it from us.

## The two files pull request 1305 waits for

They are kept as `handed-in/<fingerprint>/<id>.pdf`, and nothing loads them from the admin. Whoever runs
`backend/scripts/register_fiscal_history.py` downloads each from the bucket in Cloudflare and gives the script its path:
`--reviewed-retained-cob-16252 PDF RECORD` and `--reviewed-retained-cob-16327 PDF RECORD`. `RECORD` is the record of that
file's first download, which the script also checks. Handing in the PDF doesn't make that record.
