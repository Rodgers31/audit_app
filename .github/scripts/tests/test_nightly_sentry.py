"""Exercise the scheduled writer's actual check-in steps with an offline transport."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import yaml

from test_seed_notifications import healthy, treasury_down


ROOT = Path(__file__).resolve().parents[3]
JOBS = yaml.safe_load((ROOT / '.github/workflows/seed.yml').read_text())['jobs']
START = next(step for step in JOBS['source_plan']['steps'] if step.get('id') == 'sentry_start')
FINISH = next(step for step in JOBS['notify']['steps'] if step.get('name') == 'Finish nightly ingestion check-in')
SHA = 'a' * 40
GENERATOR = hashlib.sha256((ROOT / 'backend/seeding/current_run.py').read_bytes()).hexdigest()
KEY = 'f' * 32
CHECK_IN_ID = '67d90f50-e10c-4cb0-ac14-4cad66b156cc'
DAILY, WEEKLY = '0 2 * * 1-6', '0 3 * * 0'


def signed_needs(weekly=False, needs=None):
    needs = needs or healthy(weekly)
    receipt = json.loads(needs['seed']['outputs']['report'])
    receipt['generator_sha256'] = GENERATOR
    needs['seed']['outputs']['report'] = json.dumps(receipt)
    return needs


def execute(step, needs=None, **overrides):
    # Stub global fetch before the actual CLI starts. No network, dotenv or
    # inherited connection settings. Never invoke a workflow or a writer.
    fixture = """
global.fetch = async (url, options) => {
  require('node:fs').writeFileSync(process.env.CAPTURE, JSON.stringify({
    url, method:options.method, redirect:options.redirect, bounded:options.signal instanceof AbortSignal,
    body:JSON.parse(options.body), auth:options.headers.Authorization.startsWith('Basic '),
  }));
  if (process.env.TRANSPORT === 'throw') throw Error(process.env.SENTRY_INGESTION_DSN);
  return {status: Number(process.env.TRANSPORT || '202')};
};
"""
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        preload, output, capture = base / 'fetch.cjs', base / 'out', base / 'request'
        preload.write_text(fixture)
        env = dict(PATH=os.environ['PATH'], GITHUB_SHA=SHA, GITHUB_RUN_ATTEMPT='1',
                   GITHUB_RUN_ID='41268107359', GITHUB_OUTPUT=str(output), CAPTURE=str(capture),
                   SENTRY_INGESTION_DSN=f'https://{KEY}@o123.ingest.us.sentry.io/456',
                   SENTRY_CHECK_IN_ID=CHECK_IN_ID, PIPELINE_NEEDS=json.dumps(needs),
                   NODE_OPTIONS=f'--require={preload}')
        env.update(overrides)
        proc = subprocess.run(step['run'].split(), env=env, cwd=ROOT,
                              capture_output=True, text=True, timeout=8, check=True)
        return (json.loads(capture.read_text()) if capture.exists() else None,
                output.read_text() if output.exists() else '', proc.stdout + proc.stderr)


def conditions(step, cases):
    fixture = """
const {expr,cases} = JSON.parse(require('node:fs').readFileSync(0));
const format = (template, arg) => template.replace('{0}', arg);
const selected = new Function('github','vars','inputs','needs','format','return (' + expr + ')');
process.stdout.write(JSON.stringify(cases.map(({github,vars,inputs,needs}) =>
  selected(github,vars,inputs,needs,format))));
"""
    data = json.dumps(dict(expr=step['if'], cases=cases))
    return json.loads(subprocess.check_output(['node', '-e', fixture], input=data, text=True))


class NightlySentryTests(unittest.TestCase):
    def test_gate_selects_only_original_scheduled_writer(self):
        cases = []
        default = dict(approved_schedule=DAILY, approved_monitor=True, domain='all', run_validation=True, dry_run=False,
                       run_bootstrap=False, reacquire_pending_pdf=False, audits_review='none',
                       audits_source_acceptance='none')
        for legacy in (True, False):
            github = dict(repository='Rodgers31/audit_app', sha=SHA, run_attempt='1',
                          actor='owner' if legacy else 'github-actions[bot]',
                          ref='refs/heads/main' if legacy else f'refs/tags/ingestion-release-{SHA}',
                          event_name='schedule' if legacy else 'workflow_dispatch', event={'schedule': DAILY})
            variables = dict(INGESTION_NIGHTLY_ENABLED='true', INGESTION_WRITE_APPROVED_SHA=SHA,
                             INGESTION_APPROVED_TAG_SCHEDULE_ENABLED='false' if legacy else 'true')

            def add(want, git=None, config=None, inputs=None):
                cases.append((want, dict(github={**github, **(git or {})}, vars={**variables, **(config or {})},
                                         inputs={**default, **(inputs or {})})))

            add(True)
            add(True, git={'event': {'schedule': WEEKLY}}, inputs={'approved_schedule': WEEKLY})
            add(False, git={'run_attempt': '2'})
            add(False, git={'repository': 'other/audit_app'})
            add(False, git={'sha': 'b' * 40})
            add(False, config={'INGESTION_NIGHTLY_ENABLED': 'false'})
            add(False, config={'INGESTION_APPROVED_TAG_SCHEDULE_ENABLED': 'true' if legacy else 'false'})
            add(False, git={'ref': 'refs/heads/topic'})
            add(False, git={'event_name': 'pull_request'})
            if legacy:
                add(False, git={'event_name': 'workflow_dispatch'})
                add(False, git={'event': {'schedule': '0 2 * * *'}})
            else:
                add(False, git={'actor': 'owner'})
                add(False, git={'ref': 'refs/heads/main'})
                for key, value in default.items():
                    add(False, inputs={key: (not value) if isinstance(value, bool) else 'other'})
        self.assertEqual(conditions(START, [case for _, case in cases]), [want for want, _ in cases])
        for step in (START, FINISH):
            self.assertTrue(step['continue-on-error'])
            self.assertEqual(step['env']['SENTRY_INGESTION_DSN'], '${{ secrets.SENTRY_INGESTION_DSN }}')
        self.assertEqual(JOBS['source_plan']['outputs']['sentry_check_in_id'], '${{ steps.sentry_start.outputs.check_in_id }}')
        end_cases = [dict(github=dict(run_attempt=attempt), needs=dict(source_plan=dict(outputs=dict(sentry_check_in_id=key))))
                     for attempt, key in [('1', CHECK_IN_ID), ('1', ''), ('2', CHECK_IN_ID)]]
        self.assertEqual(conditions(FINISH, end_cases), [True, False, False])

    def test_start_and_finish_same_check_in_only_export_bounded_status(self):
        start, output, _ = execute(START)
        check_id = start['body']['check_in_id']
        self.assertEqual(output, f'check_in_id={check_id}\n')
        self.assertEqual(start['body'], dict(check_in_id=check_id, status='in_progress', environment='production',
                                             monitor_config=dict(schedule=dict(type='crontab', value='0 2 * * *'),
                                                                 timezone='UTC', checkin_margin=120, max_runtime=120,
                                                                 failure_issue_threshold=1, recovery_threshold=1)))
        for weekly in (False, True):
            finish, _, logs = execute(FINISH, signed_needs(weekly), SENTRY_CHECK_IN_ID=check_id)
            self.assertEqual(finish['body'], dict(check_in_id=check_id, environment='production', status='ok'))
            for request in (start, finish):
                self.assertEqual(request['url'], 'https://o123.ingest.us.sentry.io/api/456/cron/nightly-ingestion/')
                self.assertEqual((request['method'], request['redirect'], request['bounded'], request['auth']),
                                 ('POST', 'error', True, True))
            self.assertNotIn(KEY, logs)
            self.assertNotIn('audits', logs)

    def test_a_night_with_only_outside_gaps_is_ok(self):
        self.assertEqual(execute(FINISH, signed_needs(needs=treasury_down()))[0]['body']['status'], 'ok')

    def test_a_nightly_check_that_found_a_problem_or_never_ran_reaches_sentry(self):
        """They run after the pages refresh and turn the run red in its last job."""
        for outcome in ('failure', 'cancelled', 'skipped', '', None):
            for needs in (signed_needs(), signed_needs(needs=treasury_down())):
                needs['validate']['outputs'] = {} if outcome is None else {'nightly_checks': outcome}
                self.assertEqual(execute(FINISH, needs)[0]['body']['status'], 'error', outcome)

    def test_preserves_failed_required_source_even_with_acknowledged_refresh(self):
        for domain, extra in [
            ('fiscal_summary', {}),
            ('audits', {'status': 'completed_with_errors', 'error_count': 1, 'document_count': 3, 'accepted_documents': 2,
                        'held_proposals': [dict(document_id=9, source_sha256='1' * 64, candidate_sha256='2' * 64,
                                                previous_sha256='3' * 64, retirements=1, revisions=0)]}),
        ]:
            with self.subTest(domain=domain):
                needs = signed_needs()
                outputs = needs['seed']['outputs']
                receipt = json.loads(outputs['report'])
                receipt.update(selected_domains=[domain], classification='required_source_incomplete')
                receipt['jobs'][0].update(domain=domain, required_completion='incomplete',
                                           source_mode='partial', **extra)
                needs['source_plan']['outputs']['domains'] = json.dumps(receipt['selected_domains'])
                needs['seed']['result'] = 'failure'
                outputs.update(report=json.dumps(receipt), classification='required_source_incomplete')
                self.assertEqual(execute(FINISH, needs)[0]['body']['status'], 'error')

    def test_missing_or_failed_phase_receipt_stale_identity_or_unreadable_input_stays_red(self):
        for phase in JOBS['notify']['needs']:
            with self.subTest(phase=phase):
                needs = signed_needs(weekly=True)
                needs[phase]['result'] = 'cancelled'
                self.assertEqual(execute(FINISH, needs)[0]['body']['status'], 'error')
        for key, value in [('backend', 'false'), ('pages', 'false'), ('run_id', '2'), ('evidence_sha256', '')]:
            needs = signed_needs()
            needs['revalidate']['outputs'][key] = value
            self.assertEqual(execute(FINISH, needs)[0]['body']['status'], 'error')
        for overrides in [{'GITHUB_SHA': 'b' * 40}, {'GITHUB_RUN_ATTEMPT': '2'}, {'PIPELINE_NEEDS': '{malformed'}]:
            self.assertEqual(execute(FINISH, signed_needs(), **overrides)[0]['body']['status'], 'error')
        self.assertEqual(execute(FINISH, healthy())[0]['body']['status'], 'error')  # wrong generator

    def test_transport_failure_or_missing_dsn_keeps_writer_outcome_and_secrets_private(self):
        for overrides, sent in [({'TRANSPORT': '503'}, True), ({'TRANSPORT': 'throw'}, True),
                                ({'SENTRY_INGESTION_DSN': ''}, False),
                                ({'SENTRY_INGESTION_DSN': f'https://{KEY}@example.org/456'}, False)]:
            request, output, logs = execute(START, **overrides)
            self.assertIs(request is not None, sent)
            self.assertEqual(output, '')
            self.assertIn('::warning::', logs)
            self.assertNotIn(KEY, logs)
        request, output, _ = execute(FINISH, signed_needs(), SENTRY_CHECK_IN_ID='unbound')
        self.assertIsNone(request)
        self.assertEqual(output, '')
