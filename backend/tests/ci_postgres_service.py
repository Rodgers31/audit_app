"""Use the PostgreSQL service digest already prepared by the PR workflow."""
from pathlib import Path
from runpy import run_path


def service_image(fallback):
    selector = run_path(str(Path(__file__).resolve().parents[2]
                            / 'tools' / 'ci_postgres_image_transport.py'))
    ref = selector['select_image'](selector['SERVICE_ECR'])
    return fallback if ref == selector['SERVICE_ECR'] else ref
