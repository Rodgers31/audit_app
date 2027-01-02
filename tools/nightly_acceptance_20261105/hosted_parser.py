"""Provision and exercise the parser before the writer receives any credentials."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import digest, require
from native_corpus import pdf
from qualify_native_candidate import ASSET, REF, REPOSITORY, SOURCE_PATHS, TAG, download, verify_archive
import runtime

sys.path.insert(0, str(runtime.ROOT / 'backend'))
from seeding import isolated_parser


def prepare(root, tree, archive, wheelhouse):
    """Shared exact provisioner for a hosted canary and a real writer."""
    source = root / 'source'
    source.mkdir(mode=0o755)
    archive_source = root / 'source.tar'
    with archive_source.open('xb') as stream:
        subprocess.run(['git', 'archive', tree, *SOURCE_PATHS], cwd=runtime.ROOT,
                       env=isolated_parser.CLIENT_ENV, stdout=stream, check=True, timeout=60)
    shutil.unpack_archive(archive_source, source, filter='data')
    archive_source.unlink()
    config = root / 'docker'
    config.mkdir(mode=0o700)
    (config / 'config.json').write_bytes(b'{}\n')
    docker = isolated_parser._docker_command(root)

    manifest = json.loads((source / 'docs/operations/nightly-acceptance-20261105/native/candidate.json').read_bytes())
    require(manifest['manifest'] == isolated_parser.IMAGE
            and manifest['config'] == isolated_parser.IMAGE_CONFIG
            and manifest['layers'] == [isolated_parser.IMAGE_DIFF_ID],
            'reviewed parser identity differs')
    if archive is None:
        archive = root / ASSET
        download(f'https://github.com/{REPOSITORY}/releases/download/{TAG}/{ASSET}', archive,
                 manifest['archive_bytes'], manifest['archive_sha256'])
        verify_archive(archive, manifest)
        subprocess.run([*docker, 'image', 'load', '--input', str(archive)],
                       env=isolated_parser.CLIENT_ENV, check=True, timeout=120,
                       stdout=subprocess.DEVNULL)
        archive.unlink()
    image = isolated_parser._verified_image(docker)
    lock = source / 'backend/ingestion-runtime.lock.json'
    if wheelhouse is None:
        wheelhouse = root / 'wheels'
        runtime.acquire(lock, wheelhouse)
    wheelhouse.chmod(0o755)
    runtime.wheels_verified(runtime.load_lock(lock), wheelhouse)
    stage = root / 'install'
    stage.mkdir(mode=0o755)
    # No document enters this container. It only installs the verified wheel
    # set into a new directory; the writer later mounts that venv read-only.
    mounts = (('/source', source, ',readonly'), ('/wheels', wheelhouse, ',readonly'), ('/opt', stage, ''))
    args = []
    for target, directory, mode in mounts:
        require(',' not in str(directory) and not directory.is_symlink(), 'invalid installation mount')
        args += ['--mount', f'type=bind,source={directory},target={target}{mode}']
    subprocess.run([*docker, 'run', '--rm', '--pull=never', '--platform=linux/amd64', '--network=none',
                    '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
                    '--memory=2g', '--memory-swap=2g', '--pids-limit=64', '--cpus=2',
                    '--user', f'{os.getuid()}:{os.getgid()}',
                    '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,mode=1777,size=192m',
                    *args, '--entrypoint', '/usr/bin/env', image,
                    '-i', 'PATH=/usr/local/bin:/usr/bin:/bin', 'HOME=/tmp', 'LC_ALL=C.UTF-8',
                    '/usr/local/bin/python', '-B', '/source/tools/nightly_acceptance_20261105/runtime.py',
                    'install', '--wheelhouse', '/wheels', '--venv', '/opt/ingestion'],
                   env=isolated_parser.CLIENT_ENV, check=True, timeout=480,
                   stdout=subprocess.DEVNULL)
    (stage / 'ingestion').rename(root / 'runtime')
    stage.rmdir()
    return lock, wheelhouse


def canary(root):
    """Exercise the actual path before the job exports its verified runtime."""
    marker = root / 'writer-only'
    marker.write_text('synthetic writer-only file')
    document = root / 'owned.pdf'
    document.write_bytes(pdf([b'BT /F1 24 Tf 60 700 Td (AUDIT 310327) Tj ET']))
    try:
        result = isolated_parser._call(
            'seeding.isolated_parser:_containment_probe', document,
            {'writer_only': str(marker)}, {}, {ValueError.__name__: ValueError}, 90, root)
        require(result == {'pages': 1, 'ocr': True, 'writer_isolated': True},
                'parser container canary failed')
    finally:
        marker.unlink()
        document.unlink()


def qualify():
    """Exercise the same provisioner on a standard runner with owned input."""
    env = os.environ
    require(env.get('GITHUB_ACTIONS') == 'true'
            and env.get('RUNNER_ENVIRONMENT') == 'github-hosted'
            and env.get('GITHUB_REPOSITORY') == REPOSITORY and env.get('GITHUB_REF') == REF
            and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
            and env.get('GITHUB_JOB') == 'qualify_isolated_parser'
            and env.get('GITHUB_WORKFLOW_REF') == f'{REPOSITORY}/.github/workflows/ingestion-preflight.yml@{REF}',
            'credential-free parser qualification workflow required')
    revision = digest(env.get('GITHUB_SHA'), length=40)
    require(revision == env.get('GITHUB_WORKFLOW_SHA') == checkout_revision(),
            'qualification source differs')
    prove_no_writer_secrets(env)
    root = Path(env['RUNNER_TEMP']).resolve(strict=True) / 'qualify-isolated-parser'
    root.mkdir(mode=0o700)
    try:
        lock, wheels = prepare(root, revision, None, None)
        runtime.install(lock, wheels, root / 'writer', python_only=True)
        canary(root)
        print(f'Isolated parser provisioned and exercised for {revision}; no production connection.')
    finally:
        shutil.rmtree(root)


def checkout_revision():
    return subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=runtime.ROOT,
                                   env=isolated_parser.CLIENT_ENV, timeout=20).decode().strip()


def prove_no_writer_secrets(env):
    require(not any(name in env for name in (
        'DATABASE_URL', 'DATABASE_POOLER_URL', 'SUPABASE_SERVICE_ROLE_KEY',
        'RECEIPT_SUPABASE_SECRET_KEY', 'RECEIPT_R2_ACCESS_KEY_ID',
        'RECEIPT_R2_SECRET_ACCESS_KEY', 'RECEIPT_R2_CONTROL_TOKEN',
    )),
            'provisioning must run before writer secrets are present')


#: What the admin page can read by itself. A test compares this with seeding/source_plan.py.
ADMIN_SOURCES = frozenset('audits counties_budget county_officials cra debt_timeline economic_indicators '
                          'fiscal_summary imf_weo learning_hub national_budget national_debt national_gdp opendata '
                          'pending_bills population revenue_by_source stalled_projects'.split())


def admin_run_allowed(env):
    """Asked for on the admin page by the owner, with the id the server made: one source, the whole load, or a new report."""
    return (re.fullmatch('[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}',
                         env['SEED_PLAN_ADMIN_RUN']) is not None
            and env.get('GITHUB_ACTOR') == REPOSITORY.split('/')[0] and env.get('GITHUB_RUN_ATTEMPT') == '1'
            and (env.get('SEED_PLAN_DOMAIN') in ADMIN_SOURCES and env.get('SEED_PLAN_DRY_RUN') in ('true', 'false')
                 or (env.get('SEED_PLAN_DOMAIN'), env.get('SEED_PLAN_DRY_RUN')) in (('all', 'false'), ('new_reports', 'true')))
            and env.get('SEED_PLAN_BOOTSTRAP') == env.get('SEED_PLAN_REACQUIRE_PENDING_BILLS_PDF') == 'false'
            and not any(env.get(name) for name in ('SEED_PLAN_ROUTED_CRON', 'SEED_PLAN_AUDITS_REVIEW',
                                                   'SEED_PLAN_AUDITS_SOURCE_ACCEPTANCE')))


def main():
    env = os.environ
    ref = env.get('GITHUB_REF')
    workflow = '.github/workflows/seed.yml'
    jobs = {'migrate', 'bootstrap', 'seed', 'validate', 'new_reports'}
    job = env.get('GITHUB_JOB')
    event = env.get('GITHUB_EVENT_NAME')
    routed_schedule = env.get('SEED_PLAN_ROUTED_CRON', '')
    routing_enabled = env.get('APPROVED_SCHEDULE_ROUTING') == 'true'
    nightly_enabled = env.get('NIGHTLY_ENABLED') == 'true'
    revision = digest(env.get('GITHUB_SHA'), length=40)

    if ref == 'refs/heads/main':
        allowed_dispatch = not routed_schedule and not env.get('SEED_PLAN_ADMIN_RUN') and (
            event == 'workflow_dispatch'
            or (event == 'schedule' and nightly_enabled and not routing_enabled)
        )
    else:
        allowed_dispatch = (
            ref == f'refs/tags/ingestion-release-{revision}'
            and event == 'workflow_dispatch'
            and routing_enabled and nightly_enabled
            and (admin_run_allowed(env) if env.get('SEED_PLAN_ADMIN_RUN')
                 else env.get('GITHUB_ACTOR') == 'github-actions[bot]'
                 and routed_schedule in ('0 2 * * 1-6', '0 3 * * 0'))
        )
    require(env.get('GITHUB_ACTIONS') == 'true'
            and env.get('RUNNER_ENVIRONMENT') == 'github-hosted'
            and env.get('GITHUB_REPOSITORY') == REPOSITORY and allowed_dispatch
            and job in jobs and env.get('GITHUB_WORKFLOW_REF') == f'{REPOSITORY}/{workflow}@{ref}',
            'reviewed writer workflow required')
    require(revision == env.get('APPROVED_SHA') == env.get('GITHUB_WORKFLOW_SHA') == checkout_revision(),
            'writer source is not admitted')
    prove_no_writer_secrets(env)
    root = Path(env['RUNNER_TEMP']).resolve(strict=True) / f'isolated-parser-{job}'
    root.mkdir(mode=0o700)
    lock, wheels = prepare(root, revision, None, None)
    host = root / 'writer'
    # Native tools execute in the verified parser container exercised by canary().
    runtime.install(lock, wheels, host, python_only=True)
    canary(root)
    shutil.rmtree(wheels)
    with open(env['GITHUB_PATH'], 'a', encoding='utf-8') as out:
        out.write(f'{host}/bin\n')
    with open(env['GITHUB_ENV'], 'a', encoding='utf-8') as out:
        out.write(f'SEED_PARSER_ROOT={root}\n')
    print('Verified writer dependencies and isolated parser on this runner.')


if __name__ == '__main__':
    if sys.argv[1:] == ['--qualification']:
        qualify()
    else:
        require(not sys.argv[1:], 'unexpected writer provisioning argument')
        main()
