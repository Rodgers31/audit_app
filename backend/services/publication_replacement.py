"""Evidence needed to replace the accepted value of a comparable public cell."""

from services.figure_qualification import ObservationIdentity


def verified_replacement(
    accepted: ObservationIdentity,
    candidate: ObservationIdentity,
    qualification: dict,
) -> bool:
    """Leave the magnitude to the publisher; require evidence for the exact cell."""
    return (
        accepted == candidate
        and qualification.get("identity") == candidate.model_dump()
        and qualification.get("status") == "verified"
        and qualification.get("value_checked") is True
        and qualification.get("document_bytes_checked") is True
    )
