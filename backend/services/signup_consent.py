"""Reviewed registration notices and the Auth project's account receipts."""

from hashlib import sha256
import json
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

Language = Literal["en", "sw", "plain"]
Version = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._-]{1,80}$")]
Digest = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Wording = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]


class SignupNotice(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    version: Version
    language: Language
    wording: Wording
    terms_version: Version
    terms_label: Label
    terms_path: str = Field(pattern=r"^/terms/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
    privacy_version: Version
    privacy_label: Label
    privacy_path: str = Field(pattern=r"^/privacy/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")

    def digest(self) -> str:
        content = json.dumps(self.model_dump(), ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        return sha256(content.encode("utf-8")).hexdigest()

    def reviewed_payload(self) -> dict:
        return {**self.model_dump(), "sha256": self.digest()}


class AcceptedSignupNotice(SignupNotice):
    sha256: Digest

    @model_validator(mode="after")
    def validate_digest(self):
        notice = SignupNotice.model_validate(self.model_dump(exclude={"sha256"}))
        if notice.digest() != self.sha256:
            raise ValueError("Registration notice digest differs")
        return self


class TermsAcceptance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[1]
    accepted_at: AwareDatetime
    source: Literal["new_account", "signed_in_account"]
    notice: AcceptedSignupNotice


# Add versions only after the owner and counsel approve the exact wording,
# linked archives, age treatment and activation of the private Auth storage.
_REVIEWED_SIGNUP_NOTICES: tuple[SignupNotice, ...] = ()


def reviewed_signup_notices() -> tuple[SignupNotice, ...]:
    return _REVIEWED_SIGNUP_NOTICES
