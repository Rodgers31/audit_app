"""An identity read keeps the entity contract independently of its profile."""
from sqlalchemy import event

from models import Entity, EntityType


def test_identity_only_uses_one_bounded_query(client, db_session, seed_country):
    entity = Entity(country_id=seed_country.id, type=EntityType.MINISTRY,
                    canonical_name="Ministry of Health", slug="ministry-of-health")
    db_session.add(entity)
    db_session.commit()
    entity_id = entity.id
    db_session.expunge_all()
    engine = db_session.get_bind()
    selects = []

    def observe(_connection, _cursor, statement, _args, _context, _many):
        if statement.lstrip().upper().startswith("SELECT"):
            selects.append(statement)

    event.listen(engine, "before_cursor_execute", observe)
    try:
        response = client.get(f"/api/v1/entities/{entity_id}", params={"view": "identity"})
    finally:
        event.remove(engine, "before_cursor_execute", observe)

    assert response.status_code == 200
    assert response.json() == {"entity": {
        "id": entity_id,
        "canonical_name": "Ministry of Health",
        "type": "ministry",
        "country": "Kenya",
    }}
    assert len(selects) == 1
    assert "JOIN countries" in selects[0] and "WHERE entities.id" in selects[0]
    assert "entities.meta" not in selects[0]


def test_identity_projection_keeps_missing_and_unavailable_distinct(client, monkeypatch):
    import main

    missing = client.get("/api/v1/entities/2147483000", params={"view": "identity"})
    assert missing.status_code == 404
    assert missing.json() == {"detail": "Entity not found"}

    monkeypatch.setattr(main, "DATABASE_AVAILABLE", False)
    unavailable = client.get("/api/v1/entities/2147483000", params={"view": "identity"})
    assert unavailable.status_code == 503
    assert unavailable.json() == {"detail": "Database not available"}
