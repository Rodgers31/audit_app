"""CBK's auction result supplies the accepted-bid benchmark and its dates."""

from contextlib import nullcontext
from datetime import date, timedelta
from hashlib import sha256
import os
from pathlib import Path
import subprocess
from types import SimpleNamespace
import sys

import httpx
import pdfplumber
import pytest
import yaml

from seeding.config import SeedingSettings
from seeding.domains.national_debt import fetcher
from seeding.domains.national_debt.interest_terms import TERMS_KEY


@pytest.fixture
def auction(monkeypatch):
    today = date.today()
    issue_date = today + timedelta(days=2)
    signed_date = today - timedelta(days=2)
    issue_text = issue_date.strftime("%d/%m/%Y")
    filename = f"1181646288_RESULTS-2710-091-2685-182-2640-364-DATED-{issue_date:%d-%m-%Y}.pdf"
    url = "https://centralbank.go.ke/wp-content/uploads/statistics/" + filename
    catalog = [[issue_text, f'<a href="{url}" download>Download</a>', '2710', '2685', '2640']]
    heading = f"A. RESULTS OF 91, 182 & 364 DAYS TREASURY BILLS ISSUES 2710/091, 2684/182 & 2640/364 DATED {issue_text}"
    lines = [heading, 'Director, Financial Markets', signed_date.strftime('%B %d, %Y')]
    tables = [
        [
            [None, 'Tenor', '91 DAYS', '182 DAYS', '364 DAYS', 'TOTAL'],
            ['', 'Market Weighted Average Interest\nRate', '8.7484%', '8.8193%', '8.9858%', ''],
            [None, 'Weighted Average Interest Rate of\naccepted bids', '8.7472%', '8.8190%', '8.9858%', ''],
        ],
        [['', 'This Auction', 'Last Auction', 'Variance'], ['', '(%)', '(%)', ''],
         ['91 - day', '8.7472', '8.7422', '0.0050']],
    ]
    body = b'%PDF-1.7\nfixture'
    requests = []
    page = SimpleNamespace(extract_text=lambda: '\n'.join(lines), extract_tables=lambda: tables)
    monkeypatch.setattr(pdfplumber, 'open', lambda _: nullcontext(SimpleNamespace(pages=[page])))

    def transport(request):
        requests.append((request.method, str(request.url)))
        if str(request.url) == 'https://centralbank.go.ke/wp-admin/admin-ajax.php':
            assert request.method == 'POST' and b'post_id=23480' in request.content
            return httpx.Response(200, json={'draw': 1, 'recordsTotal': 1, 'recordsFiltered': 1, 'data': catalog})
        if str(request.url) == url:
            return httpx.Response(200, headers={'content-type': 'application/pdf'}, stream=httpx.ByteStream(body))
        return httpx.Response(307, headers={'content-type': 'text/html'}, text='Publisher site moved')

    make_client = httpx.Client
    monkeypatch.setattr(httpx, 'Client', lambda **kwargs: make_client(transport=httpx.MockTransport(transport), **kwargs))
    return SimpleNamespace(issue_date=issue_date, signed_date=signed_date, url=url, catalog=catalog,
                           lines=lines, tables=tables, requests=requests, body=body)


def _seed_payload(monkeypatch):
    loans = [{'lender': 'Treasury Bills', 'debt_category': 'domestic_bills', 'outstanding': 100_000_000}]
    monkeypatch.setattr(fetcher, 'load_json_resource', lambda **_: {'loans': loans})
    monkeypatch.setattr(fetcher, 'fetch_external_debt_from_wb_ids', lambda *args: [])
    monkeypatch.setattr(fetcher, 'fetch_external_creditors', lambda *a, **k: {
        'loans': [], 'year': 2025, 'creditors': [], 'coverage': {},
    })
    monkeypatch.setattr(fetcher, 'fetch_domestic_debt_from_cbk_bulletin', lambda *args: loans)
    def unavailable_bond_register(*args):
        raise ValueError('Bond register is outside the auction fixture')

    monkeypatch.setattr(fetcher, 'fetch_bond_register', unavailable_bond_register)
    with httpx.Client() as client:
        payload = fetcher.fetch_debt_payload(client, SeedingSettings(live_pdf_fetch_enabled=True))
    return payload['loans'][0][TERMS_KEY]


def test_debt_fetch_uses_the_signed_result_when_the_old_key_rates_url_moves(monkeypatch, auction):
    terms = _seed_payload(monkeypatch)
    assert terms['rate_pct'] == 8.7472
    source = terms['rate_source']
    assert source['accepted_bid_rate_pct'] == '8.7472'
    assert source['market_weighted_rate_pct'] == '8.7484'
    assert source['issue_date'] == auction.issue_date.isoformat()
    assert source['signed_date'] == auction.signed_date.isoformat()
    assert source['publisher_date'] == source['signed_date']
    assert source['date_basis'] == 'auction_results_signed_date'
    assert source['as_of'] is None
    assert source['url'] == auction.url
    assert source['document_sha256'] == sha256(auction.body).hexdigest()


@pytest.mark.parametrize('defect', ['foreign_link', 'listing_issue', 'issue_date', 'future_signature',
                                   'stale_signature', 'wrong_tenor', 'different_accepted_rate'])
def test_unqualified_auction_is_withheld_by_health_and_debt_fetcher(monkeypatch, auction, capsys, defect):
    from seeding import cbk_tbill_auction

    if defect == 'foreign_link':
        auction.catalog[0][1] = auction.catalog[0][1].replace('centralbank.go.ke', 'fixture.invalid')
    elif defect == 'listing_issue':
        auction.catalog[0][2] = '2709'
    elif defect == 'issue_date':
        auction.lines[0] = auction.lines[0].replace(auction.issue_date.strftime('%d/%m/%Y'), '01/01/2000')
    elif defect == 'future_signature':
        auction.lines[2] = (date.today() + timedelta(days=2)).strftime('%B %d, %Y')
    elif defect == 'stale_signature':
        auction.lines[2] = (date.today() - timedelta(days=21)).strftime('%B %d, %Y')
    elif defect == 'wrong_tenor':
        auction.tables[0][0][2] = '182 DAYS'
    elif defect == 'different_accepted_rate':
        auction.tables[1][2][1] = '8.7484'

    monkeypatch.setattr(sys, 'argv', ['cbk_tbill_auction', cbk_tbill_auction.CBK_TBILL_RESULTS, '5'])
    assert cbk_tbill_auction._probe() == 0
    assert capsys.readouterr().out == '422 0\n'
    terms = _seed_payload(monkeypatch)
    assert terms['rate_pct'] is None
    assert terms['annual_cost_kes'] is None
    assert terms['rate_absent_reason']
    if defect in ('foreign_link', 'listing_issue'):
        assert all(method == 'POST' for method, _ in auction.requests)


def test_qualified_auction_health_reports_the_verified_result(monkeypatch, auction, capsys):
    from seeding import cbk_tbill_auction

    monkeypatch.setattr(sys, 'argv', ['cbk_tbill_auction', cbk_tbill_auction.CBK_TBILL_RESULTS, '5'])
    assert cbk_tbill_auction._probe() == 0
    assert capsys.readouterr().out == '200 0\n'


@pytest.mark.parametrize(('status', 'warnings'), [('200', 0), ('307', 1)])
def test_health_shell_uses_the_auction_probe_without_making_it_required(tmp_path, status, warnings):
    root = Path(__file__).resolve().parents[2]
    workflow = yaml.safe_load((root / '.github/workflows/seed.yml').read_text())
    script = next(step['run'] for step in workflow['jobs']['healthcheck']['steps'] if step.get('id') == 'check')
    url = 'https://centralbank.go.ke/statistics/treasury-bills-results/'
    inventory = tmp_path / 'seed-health-inventory'
    inventory.write_text(f'national_debt Tbill key rates|{url}|false|cbk_tbill_auction\n')
    python = tmp_path / 'python3'
    python.write_text(
        '#!/bin/sh\n'
        'case "$1:$2:$3" in\n'
        f'  -B:-m:seeding.cbk_tbill_auction) [ "$4" = "{url}" ] || exit 94; '
        f'printf "{status} 0\\n";;\n'
        '  -:*) exec "$REAL_PYTHON" "$@";;\n'
        '  *) exit 95;;\n'
        'esac\n'
    )
    python.chmod(0o700)
    curl = tmp_path / 'curl'
    curl.write_text('#!/bin/sh\nexit 96\n')
    curl.chmod(0o700)
    output = tmp_path / 'output'
    result = subprocess.run(
        ['bash', '-eo', 'pipefail', '-c', script], cwd=root,
        env={'PATH': f'{tmp_path}:{os.defpath}', 'REAL_PYTHON': sys.executable,
             'RUNNER_TEMP': str(tmp_path), 'GITHUB_STEP_SUMMARY': str(tmp_path / 'summary'),
             'GITHUB_OUTPUT': str(output)}, text=True, capture_output=True, timeout=10,
    )
    assert result.returncode == 0, result.stderr
    assert f'Critical Failures: 0 | Warnings: {warnings} | Not probed: 0' in result.stdout
    assert 'has_failures=false' in output.read_text()
