from fastapi import Depends, Header, HTTPException

from app.core.config import settings
from app.core.security import decode_access_token


async def require_admin(authorization: str | None = Header(default=None)) -> str:
    if not authorization:
        raise HTTPException(status_code=401, detail="missing authorization")

    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="invalid authorization header")

    try:
        subject = decode_access_token(token)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc

    if subject != settings.admin_username:
        raise HTTPException(status_code=403, detail="forbidden")
    return subject
