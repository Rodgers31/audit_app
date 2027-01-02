"""Hosted preparation rejects nonadmitted writer contexts before side effects."""
import pytest

from common import Refusal
import hosted_parser


@pytest.fixture
def writer(monkeypatch, tmp_path):
    values = {
        'GITHUB_ACTIONS': 'true', 'RUNNER_ENVIRONMENT': 'github-hosted',
        'GITHUB_REPOSITORY': 'Rodgers31/audit_app', 'GITHUB_REF': 'refs/heads/main',
        'GITHUB_JOB': 'seed', 'GITHUB_WORKFLOW_REF': 'Rodgers31/audit_app/.github/workflows/seed.yml@refs/heads/main',
        'GITHUB_EVENT_NAME': 'schedule', 'NIGHTLY_ENABLED': 'true', 'GITHUB_SHA': 'a' * 40,
        'GITHUB_WORKFLOW_SHA': 'a' * 40, 'APPROVED_SHA': 'a' * 40, 'RUNNER_TEMP': str(tmp_path),
    }
    monkeypatch.setattr(hosted_parser, 'checkout_revision', lambda: 'a' * 40)
    monkeypatch.setattr(hosted_parser.os, 'environ', values)
    return values


@pytest.mark.parametrize(('name', 'value'), [
    ('GITHUB_ACTIONS', 'false'), ('GITHUB_JOB', 'notify'), ('RUNNER_ENVIRONMENT', 'self-hosted'),
    ('GITHUB_REF', 'refs/heads/topic'), ('GITHUB_WORKFLOW_REF', 'another-workflow'),
    ('GITHUB_EVENT_NAME', 'pull_request'), ('NIGHTLY_ENABLED', 'false'),
    ('APPROVED_SHA', 'b' * 40), ('GITHUB_WORKFLOW_SHA', 'b' * 40),
    ('DATABASE_URL', 'synthetic'), ('DATABASE_POOLER_URL', 'synthetic'),
    ('SUPABASE_SERVICE_ROLE_KEY', 'synthetic'), ('RECEIPT_SUPABASE_SECRET_KEY', 'synthetic'),
    ('RECEIPT_R2_ACCESS_KEY_ID', 'synthetic'), ('RECEIPT_R2_SECRET_ACCESS_KEY', 'synthetic'),
    ('RECEIPT_R2_CONTROL_TOKEN', 'synthetic'),
])
def test_nonadmitted_writer_never_provisions(writer, tmp_path, name, value):
    writer[name] = value
    with pytest.raises(Refusal):
        hosted_parser.main()
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize('changes', [
    {},
    {'GITHUB_ACTOR': 'owner'},
    {'APPROVED_SCHEDULE_ROUTING': 'false'},
    {'NIGHTLY_ENABLED': 'false'},
    {'SEED_PLAN_ROUTED_CRON': 'unknown'},
    {'GITHUB_WORKFLOW_SHA': 'b' * 40},
    {'APPROVED_SHA': 'b' * 40},
])
def test_release_tag_reaches_provisioning_only_with_the_exact_approved_context(
    writer, tmp_path, monkeypatch, changes,
):
    class ProvisioningReached(Exception):
        pass

    def stop_at_provisioning(*args):
        raise ProvisioningReached

    ref = 'refs/tags/ingestion-release-' + writer['APPROVED_SHA']
    writer.update(
        GITHUB_REF=ref, GITHUB_WORKFLOW_REF=f'Rodgers31/audit_app/.github/workflows/seed.yml@{ref}',
        GITHUB_EVENT_NAME='workflow_dispatch', GITHUB_ACTOR='github-actions[bot]',
        APPROVED_SCHEDULE_ROUTING='true', SEED_PLAN_ROUTED_CRON='0 3 * * 0',
    )
    writer.update(changes)
    monkeypatch.setattr(hosted_parser, 'prepare', stop_at_provisioning)
    with pytest.raises(Refusal if changes else ProvisioningReached):
        hosted_parser.main()
    assert bool(list(tmp_path.iterdir())) is (not changes)


@pytest.mark.parametrize('changes', [
    {},
    {'SEED_PLAN_DOMAIN': 'cra', 'SEED_PLAN_DRY_RUN': 'false'},
    pytest.param({'SEED_PLAN_DOMAIN': 'all', 'SEED_PLAN_DRY_RUN': 'false'}, id='the whole load'),
    pytest.param({'GITHUB_SHA': 'b' * 40}, id='another commit'),
    pytest.param({'GITHUB_REF': 'refs/heads/main'}, id='main'),
    pytest.param({'GITHUB_REF': 'refs/tags/v1'}, id='another tag'),
    pytest.param({'GITHUB_EVENT_NAME': 'repository_dispatch'}, id='another event'),
    pytest.param({'GITHUB_ACTOR': 'github-actions[bot]'}, id='the bot'),
    pytest.param({'GITHUB_ACTOR': 'someone'}, id='somebody else'),
    pytest.param({'GITHUB_RUN_ATTEMPT': '2'}, id='the same run again'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': ''}, id='no id'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': 'yes'}, id='a word for an id'),
    pytest.param({'SEED_PLAN_ADMIN_RUN': '7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b\n'}, id='an id with a line end'),
    pytest.param({'SEED_PLAN_ROUTED_CRON': '0 3 * * 0'}, id='at the hour of the night'),
    pytest.param({'SEED_PLAN_ROUTED_CRON': '0 3 * * 0', 'GITHUB_ACTOR': 'github-actions[bot]'}, id='the night, with an id'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all'}, id='a try of every source'),
    pytest.param({'SEED_PLAN_DOMAIN': 'all', 'SEED_PLAN_DRY_RUN': 'false', 'SEED_PLAN_AUDITS_REVIEW': 'oag-2542-20261026'},
                 id='the whole load with a repair'),
    pytest.param({'SEED_PLAN_DOMAIN': 'new_reports'}, id='a new report'),
    pytest.param({'SEED_PLAN_DOMAIN': 'new_reports', 'SEED_PLAN_DRY_RUN': 'false'}, id='a new report, as a load'),
    pytest.param({'SEED_PLAN_DOMAIN': 'county_borrowing'}, id='a source the page does not have'),
    pytest.param({'SEED_PLAN_BOOTSTRAP': 'true'}, id='the weekly base data'),
    pytest.param({'SEED_PLAN_AUDITS_REVIEW': 'oag-2542-20261026'}, id='the audit repair'),
    pytest.param({'SEED_PLAN_AUDITS_SOURCE_ACCEPTANCE': 'oag-combined-catalogue-20261101'}, id='the reviewed audit reports'),
    pytest.param({'SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF': 'true'}, id='the fresh download'),
    pytest.param({'SEED_PLAN_DRY_RUN': ''}, id='neither a try nor a load'),
    pytest.param({'NIGHTLY_ENABLED': 'false'}, id='loads switched off'),
    pytest.param({'APPROVED_SCHEDULE_ROUTING': 'false'}, id='the approved release not in use'),
])
def test_one_source_from_the_admin_page_reaches_provisioning_only_as_asked(writer, tmp_path, monkeypatch, changes):
    class ProvisioningReached(Exception):
        pass

    def stop_at_provisioning(*args):
        raise ProvisioningReached

    writer.update({
        'GITHUB_REF': 'refs/tags/ingestion-release-' + writer['APPROVED_SHA'], 'GITHUB_EVENT_NAME': 'workflow_dispatch',
        'GITHUB_ACTOR': 'Rodgers31', 'GITHUB_RUN_ATTEMPT': '1', 'APPROVED_SCHEDULE_ROUTING': 'true',
        'SEED_PLAN_ADMIN_RUN': '7d8f2a10-3b5c-4e6f-8a9b-0c1d2e3f4a5b', 'SEED_PLAN_ROUTED_CRON': '',
        'SEED_PLAN_DOMAIN': 'counties_budget', 'SEED_PLAN_DRY_RUN': 'true', 'SEED_PLAN_BOOTSTRAP': 'false',
        'SEED_PLAN_AUDITS_REVIEW': '', 'SEED_PLAN_AUDITS_SOURCE_ACCEPTANCE': '',
        'SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF': 'false', **changes,
    })
    writer['GITHUB_WORKFLOW_REF'] = f"Rodgers31/audit_app/.github/workflows/seed.yml@{writer['GITHUB_REF']}"
    monkeypatch.setattr(hosted_parser, 'prepare', stop_at_provisioning)
    allowed = (not changes or changes.get('SEED_PLAN_DOMAIN') in ('cra', 'all') and changes.get('SEED_PLAN_DRY_RUN') == 'false'
               and 'SEED_PLAN_AUDITS_REVIEW' not in changes or changes == {'SEED_PLAN_DOMAIN': 'new_reports'})
    with pytest.raises(ProvisioningReached if allowed else Refusal):
        hosted_parser.main()
    assert bool(list(tmp_path.iterdir())) is allowed
