"""A module may not advertise an HTTP endpoint that nothing in this repo serves.

Issue #196 §B. ``extractors/government/comprehensive_government_extractor.py``
closes every run by publishing this alongside the counts it actually made::

    "api_integration": {
        "ready_for_ui": True,
        "endpoints_available": [
            "/counties/{name} - Individual county data",
            "/audit/queries - County audit queries",
            "/national/issues - National government issues",
            "/national/ministries - Ministry performance",
            "/national/debt - National debt analysis",
            "/analytics/summary - Overall transparency metrics",
        ],
    },

``/national/issues``, ``/national/ministries`` and ``/national/debt`` were the
three routes PR #191 deleted when it withdrew the six methods that typed in the
national debt. The extractor kept advertising them. The other three resolved
then: ``/counties/{county_name}`` at ``apis/modernized_api.py:228``,
``/audit/queries`` at ``apis/modernized_api.py:286``, ``/analytics/summary`` at
``apis/county_analytics_api.py:371``. Only ``/audit/queries`` still does. The
other two have since been withdrawn because they served named counties a file
whose every figure but population is modelled — see
``test_no_route_reads_the_modelled_county_file.py``.

WHY THIS NEEDS A RULE OF ITS OWN. #195 removed the ``coverage_analysis`` block
from the same file — "Complete - All 47 counties covered", ``transparency_score:
95`` — and the figure guard caught the score because ``transparency_score`` is
on its list of measured quantities. Nothing caught the sentence beside it, and
nothing catches this: a path is a string, not a figure, and it names no county.
The three guards this one sits beside would all stay green on a module
advertising a hundred routes that do not exist.

The defect is the same one the chain has been withdrawing, in its plainest
form: a statement published about the world that nobody checked. The
difference here is that it is trivially checkable — either a route exists or it
does not — and a check that cheap has no excuse for being absent.

THE RULE. Every string under a key containing ``endpoint`` that begins with
``/`` names a path. That path, with its parameters flattened, must match a
route some module in this repo registers with a FastAPI/Flask-style decorator
(``@app.get("/x")``, ``@router.post("/y")``). Text after the path is free —
these entries are ``"/path - description"`` — and only the leading token is
read.

PARAMETER NAMES ARE NOT PART OF THE PATH. ``/counties/{name}`` is served by
``@app.get("/counties/{county_name}")``. Both flatten to ``/counties/{}``. A
rule that compared parameter names would report a defect where the only
difference is what the author called the variable.

THE ROUTER'S PREFIX IS PART OF THE PATH. ``@router.get("/counties/{county}")``
on ``APIRouter(prefix="/api/v1/budget-records")`` serves
``/api/v1/budget-records/counties/{}`` and nothing shorter.

Traversal covers the shared whole-tree source set; parse errors fail closed.
This is a static decorator registry, not proof that a deployed app mounts a route.
Relative paths with a directly attached, valid remote HTTP(S) ``base_url``
belong to that explicit other service. This context is not inherited by nested
or neighboring mappings and does not cover local or dynamically replaced URLs.

WHAT IS NOT CHECKED, deliberately. ``ready_for_ui: True`` in the block above is
a literal that cannot become False whatever the run found, and it is the last
of the self-assessment #195 was withdrawing. It goes with the block, but there
is no rule here for it: a rule barring ``True`` under keys like ``ready_*`` or
``is_*`` would have to distinguish a self-assessment from an ordinary
configuration flag, and it cannot, so it would be a vocabulary that rots. This
guard checks the one claim in that block that is mechanically decidable. If
somebody restores ``ready_for_ui: True`` on its own, nothing here will catch
it, and saying so is better than pretending otherwise.

ESCAPE HATCH, following the three guards beside this file: a suppression must
carry a written reason. Put

    # endpoint-ok: <why this path need not resolve here>

on the line the string sits on, or the line above it. A path served by another
service is a legitimate reason; writing it down is the point.
"""

from __future__ import annotations

import ast
import ipaddress
import re
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from tests._repo_tree import REPO_ROOT, python_modules, rel as _rel
from tests._guard_suppression import suppressed

ROUTE_ROOTS = SCANNED_ROOTS = (REPO_ROOT,)

SUPPRESSION = "endpoint-ok:"

HTTP_METHODS = frozenset(
    {"get", "post", "put", "patch", "delete", "head", "options", "route", "api_route"}
)

# The leading path token of an advertisement string: "/national/debt - blah".
LEADING_PATH = re.compile(r"^(/[A-Za-z0-9_\-{}/.]*)")

EXCLUDED_DIRS = frozenset(
    {".venv", ".venv313", "node_modules", "site-packages", "__pycache__"}
)


def flatten(path: str) -> str:
    """``/counties/{county_name}`` and ``/counties/{name}`` both to ``/counties/{}``."""
    return re.sub(r"\{[^}]*\}", "{}", path.rstrip("/")) or "/"


def _router_prefixes(tree: ast.AST) -> dict[str, list[tuple[int, str | None]]]:
    """``name -> [(line, prefix)]`` for each ``name = APIRouter(...)``.

    ``None`` is a prefix that is not a literal, so the address is not known.
    """
    found: dict[str, list[tuple[int, str | None]]] = {}
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Assign) and isinstance(node.value, ast.Call)):
            continue
        func = node.value.func
        if (func.id if isinstance(func, ast.Name) else getattr(func, "attr", None)) != "APIRouter":
            continue
        given = next((k.value for k in node.value.keywords if k.arg == "prefix"), ast.Constant(""))
        literal = isinstance(given, ast.Constant) and isinstance(given.value, str)
        for target in node.targets:
            if isinstance(target, ast.Name):
                found.setdefault(target.id, []).append((node.lineno, given.value if literal else None))
    return found


def find_registered_routes(source: str, where: str = "<source>") -> set[str]:
    """Flattened full addresses, router prefix included, registered in ``source``.

    A name can be assigned twice in one module, so the last assignment above
    the decorator is the router it uses. A route whose prefix is not a literal
    is left out: an unknown address must not make an advertisement look served.
    """
    tree = ast.parse(source, filename=where)
    routes: set[str] = set()
    prefixes = _router_prefixes(tree)
    for node in ast.walk(tree):
        for decorator in getattr(node, "decorator_list", []):
            if not isinstance(decorator, ast.Call) or not decorator.args:
                continue
            func = decorator.func
            if not (isinstance(func, ast.Attribute) and func.attr in HTTP_METHODS):
                continue
            first = decorator.args[0]
            if isinstance(first, ast.Constant) and isinstance(first.value, str):
                name = func.value.id if isinstance(func.value, ast.Name) else None
                above = [at for at in prefixes.get(name, ()) if at[0] < decorator.lineno]
                prefix = max(above, key=lambda at: at[0])[1] if above else ""
                if prefix is not None and (prefix + first.value).startswith("/"):
                    routes.add(flatten(prefix + first.value))
    return routes


def find_advertised_paths(
    source: str, where: str = "<source>"
) -> list[tuple[str, int]]:
    """Every ``(path, lineno)`` advertised under an ``endpoint``-ish key."""
    tree = ast.parse(source, filename=where)
    lines = source.splitlines()
    sites = [
        n
        for n in ast.walk(tree)
        if isinstance(n, ast.Constant)
        and isinstance(n.value, str)
        and LEADING_PATH.match(n.value.strip())
    ]
    advertised: list[tuple[str, int]] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Dict):
            continue
        # A directly attached absolute remote base URL identifies the service
        # owning these relative paths. Do not infer it from siblings, outer
        # containers, variables or an invalid/local URL.
        if _has_explicit_remote_base(node):
            continue
        for key, value in zip(node.keys, node.values):
            if not (isinstance(key, ast.Constant) and isinstance(key.value, str)):
                continue
            if "endpoint" not in key.value.lower():
                continue
            elements = (
                value.elts
                if isinstance(value, (ast.List, ast.Tuple, ast.Set))
                else [value]
            )
            for element in elements:
                if not (
                    isinstance(element, ast.Constant) and isinstance(element.value, str)
                ):
                    continue
                match = LEADING_PATH.match(element.value.strip())
                if not match or suppressed(lines, element, SUPPRESSION, sites):
                    continue
                advertised.append((match.group(1), element.lineno))
    return advertised


def _has_explicit_remote_base(node: ast.Dict) -> bool:
    if any(not isinstance(key, ast.Constant) for key in node.keys):
        # Unpacking and computed keys may replace the URL at runtime.
        return False
    base_keys = [
        key
        for key in node.keys
        if isinstance(key, ast.Constant) and key.value == "base_url"
    ]
    if len(base_keys) != 1:
        return False  # duplicate keys are ambiguous source context
    for key, value in zip(node.keys, node.values):
        if not (
            isinstance(key, ast.Constant)
            and key.value == "base_url"
            and isinstance(value, ast.Constant)
            and isinstance(value.value, str)
        ):
            continue
        try:
            url = urlsplit(value.value)
            host = url.hostname
            if url.scheme not in {"http", "https"} or not host:
                continue
            host = host.rstrip(".")
            if host.lower() == "localhost" or host.lower().endswith(".localhost"):
                continue
            try:
                address = ipaddress.ip_address(host)
                address = getattr(address, "ipv4_mapped", None) or address
                if address.is_loopback or address.is_unspecified:
                    continue
            except ValueError:
                labels = host.split(".")
                # HTTP clients may interpret short, octal or hexadecimal IPv4
                # forms as addresses. Refuse ambiguous numeric DNS labels
                # instead of letting a legacy loopback form claim remoteness.
                # This is lexical/local parsing; it performs no DNS lookup.
                if all(
                    re.fullmatch(r"(?:[0-9]+|0[xX][0-9a-fA-F]+)", label)
                    for label in labels
                ):
                    continue
                if len(labels) < 2 or any(
                    not re.fullmatch(
                        r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?", label
                    )
                    for label in labels
                ):
                    continue
            # Accessing port also refuses malformed netlocs such as :abc.
            url.port
        except ValueError:
            continue
        return True
    return False


def find_unserved_advertisements(
    source: str, served: set[str], where: str = "<source>"
) -> list[str]:
    """Every advertised path in ``source`` that ``served`` does not cover.

    This is the detector; the tests below are thin wrappers around it — over
    the real tree, over the block it was written for, and over what must stay
    legal.
    """
    findings: list[str] = []
    for path, lineno in find_advertised_paths(source, where):
        if flatten(path) not in served:
            findings.append(
                f"{where}:{lineno}: advertises {path!r}, which no module in this "
                f"repo registers. An endpoint list that outlives its endpoints "
                f"is a claim about a service that will not answer."
            )
    return findings


SERVED_ROUTES: set[str] = set()
ROUTE_SOURCE: dict[str, str] = {}
SCANNED_MODULES = python_modules()
for _module in SCANNED_MODULES:
    # Parse errors fail collection instead of silently removing a route source.
    for _route in find_registered_routes(
        _module.read_text(encoding="utf-8"), _rel(_module)
    ):
        SERVED_ROUTES.add(_route)
        ROUTE_SOURCE.setdefault(_route, _rel(_module))


def test_the_route_table_is_populated():
    """Anti-vacuity, and it is the whole ballgame.

    If the route scan returns nothing, every advertised path is "unserved" and
    the sweep below fails loudly — which is safe. The dangerous direction is
    the other one: a route table that silently swallowed everything would make
    every advertisement look served. Neither may pass unnoticed, so pin both
    the size of the table and one route we know by name.
    """
    surviving = [root for root in ROUTE_ROOTS if root.is_dir()]
    if not surviving:
        pytest.fail("repository source root is absent")
    assert len(SERVED_ROUTES) > 20, (
        f"only {len(SERVED_ROUTES)} routes found across "
        f"{', '.join(r.name for r in surviving)} — the scan is not reading "
        f"decorators any more, and every advertisement would read as broken"
    )
    assert (
        "/audit/queries" in SERVED_ROUTES
    ), "a route this repo demonstrably serves is missing from the table"


def test_the_detector_catches_the_payload_it_was_written_for():
    """Positive control. Proves a green run below means clean, not blind.

    This is the block withdrawn from
    ``extractors/government/comprehensive_government_extractor.py:472-482``,
    checked against the routes the repo actually registers today.
    """
    known_bad = """
results = {
    "api_integration": {
        "ready_for_ui": True,
        "endpoints_available": [
            "/counties/{name} - Individual county data",
            "/audit/queries - County audit queries",
            "/national/issues - National government issues",
            "/national/ministries - Ministry performance",
            "/national/debt - National debt analysis",
            "/analytics/summary - Overall transparency metrics",
        ],
    },
}
"""
    findings = find_unserved_advertisements(known_bad, SERVED_ROUTES, "known_bad.py")
    blob = "\n".join(findings)
    for gone in ("/national/issues", "/national/ministries", "/national/debt"):
        assert (
            gone in blob
        ), f"{gone} was deleted by #191 and must be flagged: {findings}"
    # Withdrawn from apis/county_analytics_api.py and apis/modernized_api.py,
    # which served them from a file whose every figure but population is
    # modelled.
    for withdrawn in ("/analytics/summary", "/counties/{name}"):
        assert (
            withdrawn in blob
        ), f"{withdrawn} is no longer served and must be flagged: {findings}"
    assert (
        "/audit/queries" not in blob
    ), f"/audit/queries does resolve today and must not be flagged: {findings}"
    assert len(findings) == 5, f"expected exactly five findings, got: {findings}"

    # An empty suppression buys nothing.
    unreasoned = '{"endpoints": ["/national/debt"]}  # endpoint-ok:'
    assert find_unserved_advertisements(
        unreasoned, SERVED_ROUTES, "u.py"
    ), "an empty suppression bought silence for free"


def test_the_detector_leaves_served_paths_and_prose_alone():
    """Negative control. Parameter names and free text must not matter."""
    served = {"/counties/{}", "/audit/queries", "/reports/{}/pages/{}"}

    # The parameter is named differently at each end; the path is the same.
    legal = """
info = {
    "endpoints_available": [
        "/counties/{name} - by county",
        "/counties/{county_name}",
        "/audit/queries - every query",
        "/reports/{report_id}/pages/{page_no} - one page",
    ],
}
"""
    assert not find_unserved_advertisements(
        legal, served, "legal.py"
    ), find_unserved_advertisements(legal, served, "legal.py")

    # A key with no "endpoint" in it is not an advertisement, and a string that
    # does not open with a path is not a path.
    quiet = """
config = {"docs": ["see /national/debt in the old API"], "prefix": "/national"}
notes = {"endpoint_notes": ["retired in #191"]}
"""
    assert not find_unserved_advertisements(
        quiet, served, "quiet.py"
    ), find_unserved_advertisements(quiet, served, "quiet.py")

    # A signed suppression is honoured.
    signed = (
        'x = {"endpoints": [\n'
        '    "/external/thing",  # endpoint-ok: served by the county portal, not us\n'
        "]}\n"
    )
    assert not find_unserved_advertisements(
        signed, served, "signed.py"
    ), "a suppression with a written reason must be honoured"


def test_a_router_prefix_is_part_of_the_address():
    """``/counties/{county}`` under a prefix does not serve ``/counties/{name}``.

    RED before the prefix was read: a router at ``/api/v1/budget-records``
    made the withdrawn ``/counties/{name}`` look served.
    """
    source = '''
router = APIRouter(prefix="/api/v1/budget-records", tags=["x"])

@router.get("/counties/{county}")
def county(county: str): ...

@router.get("")
def index(): ...

plain = APIRouter()

@plain.get("/healthz")
def healthz(): ...

unknown = APIRouter(prefix=PREFIX)

@unknown.get("/somewhere")
def somewhere(): ...

router = APIRouter()

@router.get("/second")
def second(): ...
'''
    assert find_registered_routes(source, "routes.py") == {
        "/api/v1/budget-records/counties/{}", "/api/v1/budget-records", "/healthz", "/second",
    }


def test_no_product_module_adds_a_prefix_where_the_scan_cannot_see_it():
    """The scan reads ``APIRouter(prefix=...)``, not ``include_router(prefix=...)``."""
    found = [
        f"{_rel(module)}:{node.lineno}"
        for module in SCANNED_MODULES if "tests" not in module.relative_to(REPO_ROOT).parts
        for node in ast.walk(ast.parse(module.read_text(encoding="utf-8")))
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
        and node.func.attr == "include_router" and any(k.arg == "prefix" for k in node.keywords)
    ]
    assert not found, f"put the prefix on the APIRouter instead: {found}"


def test_the_route_scanner_reads_decorators():
    """The route table must come from decorators, not from a text scan.

    A path mentioned in a docstring is not a route, and a route registered on a
    router rather than the app is.
    """
    source = '''
"""This module used to serve /national/debt."""

@app.get("/counties/{county_name}")
def county(county_name: str): ...

@router.post("/audit/queries")
def queries(): ...

@app.api_route("/health", methods=["GET"])
def health(): ...
'''
    routes = find_registered_routes(source, "routes.py")
    assert routes == {"/counties/{}", "/audit/queries", "/health"}, routes
    assert "/national/debt" not in routes, "a docstring mention was read as a route"


@pytest.mark.parametrize(
    "module",
    SCANNED_MODULES,
    ids=[_rel(m) for m in SCANNED_MODULES] or ["none"],
)
def test_no_module_advertises_an_endpoint_nobody_serves(module: Path):
    source = module.read_text(encoding="utf-8")
    findings = find_unserved_advertisements(source, SERVED_ROUTES, _rel(module))
    assert not findings, "\n".join(["endpoints advertised but not served:", *findings])
