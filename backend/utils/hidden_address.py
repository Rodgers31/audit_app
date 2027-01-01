"""An email address with only its first letter and its site showing."""


def hidden_address(email: str | None) -> str | None:
    name, at, site = (email or "").rpartition("@")
    return f"{name[:1]}••••@{site}" if at and name else None
