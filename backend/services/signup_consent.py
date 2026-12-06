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


# The Auth project's registration switch controls when these notices can be
# offered or recorded. Keep the same edition across both flows so accepting
# at signup satisfies the current account edition without writing a second receipt.
def _december_notice(language: Language, wording: str, terms: str, privacy: str) -> SignupNotice:
    return SignupNotice(
        version="2026-12-05-v1",
        language=language,
        wording=wording,
        terms_version="2026-12-05",
        terms_label=terms,
        terms_path="/terms/2026-12-05",
        privacy_version="2026-10-22-sentry-disclosure",
        privacy_label=privacy,
        privacy_path="/privacy/2026-10-22-sentry-disclosure",
    )


_DECEMBER_ACCOUNT_NOTICES = (
    _december_notice("en", "I agree to the account terms and acknowledge the privacy notice. Read",
                     "Terms of Use", "Privacy Policy"),
    _december_notice("sw", "Ninakubali masharti ya akaunti na ninathibitisha kuwa nimeisoma sera ya faragha. Soma",
                     "Masharti ya Matumizi", "Sera ya Faragha"),
    _december_notice("plain", "I agree to the account rules and confirm I’ve read the privacy notice. Read",
                     "Terms of Use", "Privacy Policy"),
)

_SIGNUP_AGE_DECLARATION = {
    "en": "I am 18 or older.",
    "sw": "Nina umri wa miaka 18 au zaidi.",
    "plain": "I’m 18 or older.",
}

_DECEMBER_SIGNUP_NOTICES = tuple(
    notice.model_copy(update={"wording": f"{_SIGNUP_AGE_DECLARATION[notice.language]} {notice.wording}"})
    for notice in _DECEMBER_ACCOUNT_NOTICES
)


def reviewed_signup_notices() -> tuple[SignupNotice, ...]:
    return _DECEMBER_SIGNUP_NOTICES


def reviewed_account_notices() -> tuple[SignupNotice, ...]:
    return _DECEMBER_ACCOUNT_NOTICES
