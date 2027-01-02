"""A new mapping head must retain the audit ancestor and unique-head guard."""
from types import SimpleNamespace
from pathlib import Path
import re
import pytest
import yaml
from tests.admin_audit_epoch import ephemeral_database as fixture


def test_actual_current_graph_is_one_audit_descendant():
    assert fixture.head() == 'b11e27020001'
    config = fixture.Config(str(fixture.BACKEND / 'alembic.ini'))
    config.set_main_option('script_location', str(fixture.BACKEND / 'alembic'))
    graph = fixture.ScriptDirectory.from_config(config)
    lineage = [r.revision for r in graph.walk_revisions(base='base', head=fixture.head())]
    assert lineage[:13] == [
        'b11e27020001', 'a70e27010001', 'a80e27010001', 'c9e101010001', 'a62e12020001', 'f1077e000002', 'f1077e000001', 'a939e1206001', 'b953a11e0001',
        'a756b20a0001', 'e621b17a0001', 'a706b17a0001', 'a705b15a0001',
    ]
    assert 'a611b12a0001' in lineage


def test_nightly_catalog_gate_never_advances_the_schema():
    root = Path(__file__).resolve().parents[2]
    workflow = yaml.safe_load((root / ".github/workflows/seed.yml").read_text())
    for name in ("migrate", "bootstrap", "seed", "validate", "revalidate"):
        run = "\n".join(step.get("run", "") for step in workflow["jobs"][name]["steps"])
        assert not re.search(r"\balembic\s+(?:upgrade|downgrade|stamp)\b", run)
    migration = workflow["jobs"]["migrate"]
    steps = {step["name"]: step["run"] for step in migration["steps"] if "run" in step}
    require = steps["Qualify the stored target and require the accepted schema head"]
    assert "github_database_qualify.py --seed" in require
    assert f"test \"$(alembic heads)\" = '{fixture.head()} (head)'" in require


@pytest.mark.parametrize('heads,lineage,allowed', [
    ([], [], False),
    (['first', 'second'], ['a611b12a0001'], False),
    ([False], ['a611b12a0001'], False),
    ([''], ['a611b12a0001'], False),
    (['unrelated'], ['unrelated'], False),
    (['a611b12a0001'], ['a611b12a0001'], True),
    (['descendant'], ['descendant', 'a705b15a0001', 'a611b12a0001'], True),
])
def test_single_head_and_required_audit_lineage_are_both_enforced(monkeypatch, heads, lineage, allowed):
    graph = SimpleNamespace(get_heads=lambda: heads,
        walk_revisions=lambda **kw: [SimpleNamespace(revision=r) for r in lineage])
    monkeypatch.setattr(fixture.ScriptDirectory, 'from_config', lambda config: graph)
    if allowed: assert fixture.head() == heads[0]
    else:
        with pytest.raises(RuntimeError, match='audit descendant'): fixture.head()
