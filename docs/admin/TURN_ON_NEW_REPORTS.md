# Turning on new budget reports

Nothing changes for readers on the day this goes live. Every public answer is byte for byte what it was, and so are the
47 counties' money scores. Figures change only when the owner presses "Put it on the site".

Only the owner does these, in this order. Nothing in the code does any of them, and no test needs them. Each merge, each
step on the live database and each release is a yes of its own.

1. **Merge in order:** wave 1, then wave 2, then this, then the page "New reports" (card 12) and the years on the public
   pages (card 13). Until card 13 is in, a report for 6 or 9 months can be read and looked at, and its pages don't open yet.
2. **The database step.** `b11e27020001`, after card 7's `a70e27010001`. It adds two private tables: one for the reports,
   which starts empty, and one for the last look at each of the publisher's lists. It touches no table we have. It refuses
   to be taken back while it holds a report.
3. **Release the server and the website**, as always. Before step 2 is done the server also works: it says the private place
   for reports isn't ready, and the pages keep reading the files of the release.
4. **Look at the site.** Budget, a county, a ministry group, the list of counties: the same as before.
5. **Approve the same release for the nightly load**, as always. From that night on it has one step more, "Read New
   Reports". If that step fails, the night is still what it was.
6. **Check that the server can ask the website to rebuild its pages.** In Render, the backend service, Environment:
   `REVALIDATE_SECRET`, the same one the website has. The nightly load's own call to the server needs it too, so it is most
   likely there already. Without it a report still goes up. The admin then says that some pages
   still show the old figures, and they change by themselves within a day.
7. **For a report you add yourself:** the steps in `TURN_ON_ADDED_REPORTS.md`, and card 8's key for GitHub
   (`GITHUB_RUN_TOKEN`). Without them the night still reads what it finds by itself.
8. **The next morning,** open New reports. It says when each of the publisher's two lists was last looked at.

## The first thing you will see

Most likely nothing. Readers already see the newest report of each kind that we hold. If the publisher has put out a newer
one since, it is there in the morning: read and waiting, or with the check that stopped it.

## When a report waits

- Nothing goes up by itself, ever.
- One we couldn't read can't be put up. It says which check failed and on which page. Most often our reader has to be
  taught that year's table. That is a change in the code, and the night then reads the report again by itself.
- "Put the old figures back" gives every page and score back what it had.

## At every release after that

A report you put up lives in the private table. The files in the release are what readers see when the server can't reach
the database. So before a release, in `backend` and against the live database, run
`python -m scripts.reports_up_into_files`. It only reads, and says what it would write. With `--write` it changes those files:
put them in the release. Readers see the same before and after: a report that is up in the table wins over its file.

## To stop

- Take the release back. The files that came with it are what readers see then, so run the command above first if
  a report is up.
- Nothing has to be taken out of the database. The older server doesn't look at the two tables.
