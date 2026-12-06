"""Connection authority for this lane's disposable PostgreSQL fixtures."""
import os
import re

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url

PRIMARY_PORT = 55492
FALLBACK_PORT = 62092
TARGETS = {
    PRIMARY_PORT: ("batch9_bootstrap", "batch9-inert-local", r"batch9-bootstrap-[a-z0-9-]*"),
    FALLBACK_PORT: ("batch9_bootstrap", "batch9-inert-local", r"batch9-bootstrap-auto-[0-9a-f]{16}"),
    55590: ("batch9_review_590", "batch9-review-590-inert", r"batch9-review-590-[a-z0-9-]*"),
}


def owned_url(raw, *, allow_schema=False):
    try:
        url = make_url(raw)
        user, password, database_pattern = TARGETS[url.port]
        valid = (url.drivername in {"postgresql", "postgresql+psycopg2"}
                 and url.host == "127.0.0.1" and url.username == user
                 and url.password == password and url.database is not None
                 and len(url.database) <= 63
                 and re.fullmatch(database_pattern, url.database))
        if not valid:
            raise ValueError()
        if url.query:
            options = url.query.get("options")
            if not (allow_schema and set(url.query) == {"options"}
                    and isinstance(options, str)
                    and re.fullmatch(r"-csearch_path=(?:bootstrap|spec|adversarial)_[0-9a-f]{32}", options)):
                raise ValueError()
        if any(name.startswith("PG") and value for name, value in os.environ.items()):
            raise ValueError()
        return url.set(drivername="postgresql+psycopg2")
    except (ValueError, TypeError, KeyError):
        raise ValueError("Expected an owned bootstrap database without libpq redirects") from None


def owned_engine(raw, *, allow_schema=False, **kwargs):
    url = owned_url(raw, allow_schema=allow_schema)
    supplied = kwargs.pop("connect_args", {})
    limits = {
        "connect_timeout": (1, 8), "keepalives": (0, 1),
        "keepalives_idle": (1, 60), "keepalives_interval": (1, 60),
        "keepalives_count": (1, 10), "tcp_user_timeout": (1, 60000),
    }
    if (type(supplied) is not dict or set(supplied) - set(limits)
            or any(type(value) is not int or not limits[key][0] <= value <= limits[key][1]
                   for key, value in supplied.items())):
        raise ValueError("Expected bounded owned connection timing arguments")
    pinned = {
        "host": "127.0.0.1", "hostaddr": "127.0.0.1", "port": url.port,
        "dbname": url.database, "user": url.username, "password": url.password,
        "sslmode": "disable", "gssencmode": "disable", "connect_timeout": 8,
    }
    pinned.update(supplied)
    return create_engine(url, connect_args=pinned, **kwargs)


def schema_url(raw, schema):
    if not re.fullmatch(r"(?:bootstrap|spec|adversarial)_[0-9a-f]{32}", schema):
        raise ValueError("Expected an owned bootstrap schema")
    return owned_url(raw).update_query_dict({"options": f"-csearch_path={schema}"})
