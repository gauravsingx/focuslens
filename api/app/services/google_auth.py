"""Verify a Google ID token and turn it into a FocusLens account.

The browser performs the Google sign-in and hands us the resulting ID token.
That token is attacker-controlled until proven otherwise, so every claim is
checked by Google's own library before any of it is believed:

  * the signature, against Google's rotating public keys,
  * the audience, which must be *our* client id and not another site's,
  * the issuer and the expiry.

Only `sub` and a verified email are then trusted. Nothing the browser says
about who the user is -- name, email, id -- is accepted on its own.
"""
from __future__ import annotations

from dataclasses import dataclass

from fastapi import HTTPException, status

from app.config import settings

# Google mints ID tokens under one of these two issuers.
_ISSUERS = ("accounts.google.com", "https://accounts.google.com")

INVALID_GOOGLE_TOKEN = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="That Google sign-in could not be verified. Please try again.",
)


@dataclass(frozen=True)
class GoogleIdentity:
    """The handful of claims we are willing to act on."""

    subject: str
    email: str
    name: str


def is_enabled() -> bool:
    """True when a client id is configured, so the button should be offered."""
    return bool(settings.google_client_id)


def _verify_with_google(credential: str) -> dict:
    """Check the token's signature, audience and expiry with Google.

    Isolated so tests can stand in for the network call without also
    bypassing the claim checks that follow it.
    """
    # Imported here so the app still starts if the optional library is absent.
    # google-auth needs `requests` for its HTTP transport and does not depend
    # on it, so this import is the first place a missing one shows up.
    try:
        from google.auth.transport import requests as google_requests
        from google.oauth2 import id_token as google_id_token
    except ImportError as missing:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sign in with Google is unavailable: the server is missing "
            f"a required library ({missing.name}).",
        ) from None

    try:
        return google_id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            settings.google_client_id,
        )
    except Exception:  # noqa: BLE001 - any failure means "do not trust this"
        raise INVALID_GOOGLE_TOKEN from None


def verify_id_token(credential: str) -> GoogleIdentity:
    """Check a Google ID token and return the claims worth trusting."""
    if not is_enabled():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sign in with Google is not configured on this server.",
        )

    claims = _verify_with_google(credential)

    if claims.get("iss") not in _ISSUERS:
        raise INVALID_GOOGLE_TOKEN

    subject = claims.get("sub")
    email = claims.get("email")
    # An unverified email could belong to somebody else, so it cannot be used
    # to match or create an account.
    if not subject or not email or not claims.get("email_verified"):
        raise INVALID_GOOGLE_TOKEN

    name = (claims.get("name") or email.split("@")[0]).strip()[:120]
    return GoogleIdentity(subject=subject, email=email.lower(), name=name or "There")
