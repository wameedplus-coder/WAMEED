import hashlib
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status, Request, Header
from fastapi.security import OAuth2PasswordBearer
from fastapi.responses import JSONResponse

from app.database import get_db
from app.models.user import UserSession
from app.schemas.user import UserCreate, UserLogin, UserResponse, Token
from app.schemas.token import PasswordResetRequest, PasswordResetResponse, RecoveryCodeRequest
from app.services.auth_service import AuthService
from app.security import limit_auth


from pydantic import BaseModel, Field

class ResetPasswordBody(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=10, max_length=72)


class DeviceLoginConfirmBody(BaseModel):
    challenge_token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=1, max_length=72)


class DeviceLoginCancelBody(BaseModel):
    challenge_token: str = Field(min_length=20, max_length=200)


def validate_device_id(device_id: str | None) -> str:
    if not device_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A device identifier is required.",
        )
    try:
        return str(uuid.UUID(device_id))
    except (ValueError, AttributeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid device identifier.",
        )

class UserSessionResponse(BaseModel):
    id: int
    device_name: str | None = None
    browser: str | None = None
    ip_address: str | None = None
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    is_current: bool


auth_bp = APIRouter()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


@auth_bp.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register(user_data: UserCreate, request: Request, db=Depends(get_db)):
    'Register a new user.'
    limit_auth(db,request,user_data.email,"register")
    auth_service = AuthService(db)

    try:
        return auth_service.register_user(user_data)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )




@auth_bp.post("/login")
async def login(
    user_data: UserLogin,
    request: Request,
    db=Depends(get_db),
    device_id: str | None = Header(default=None, alias="X-Device-ID"),
):
    """Sign in, or request confirmation when another device is active."""

    limit_auth(db, request, user_data.email, "login")
    device_id = validate_device_id(device_id)
    auth_service = AuthService(db)

    try:
        result = auth_service.authenticate_user(
            username=user_data.email,
            password=user_data.password,
            remember_me=user_data.remember_me,
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
            device_id=device_id,
        )

        if isinstance(result, dict) and result.get("requires_device_confirmation"):
            return JSONResponse(status_code=409, content=result)

        return result

    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(e),
            headers={"WWW-Authenticate": "Bearer"},
        )


@auth_bp.post("/login/device/confirm", response_model=Token)
async def confirm_device_login(
    data: DeviceLoginConfirmBody,
    request: Request,
    db=Depends(get_db),
    device_id: str | None = Header(default=None, alias="X-Device-ID"),
):
    """Confirm signing in here and revoke the previous device session."""

    device_id = validate_device_id(device_id)
    limit_auth(db, request, data.challenge_token, "device_login_confirm")
    auth_service = AuthService(db)

    try:
        return auth_service.confirm_device_login(
            challenge_token=data.challenge_token,
            password=data.password,
            device_id=device_id,
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(e),
            headers={"WWW-Authenticate": "Bearer"},
        )


@auth_bp.post("/login/device/cancel")
async def cancel_device_login(
    data: DeviceLoginCancelBody,
    request: Request,
    db=Depends(get_db),
    device_id: str | None = Header(default=None, alias="X-Device-ID"),
):
    """Cancel the pending sign-in without affecting the active device."""

    device_id = validate_device_id(device_id)
    limit_auth(db, request, data.challenge_token, "device_login_cancel")
    auth_service = AuthService(db)

    try:
        auth_service.cancel_device_login(
            challenge_token=data.challenge_token,
            device_id=device_id,
        )
        return {"message": "Sign-in request cancelled."}
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )


@auth_bp.get("/recovery-options")
def recovery_options():
    from app.services.recovery_service import options
    return options()


@auth_bp.post("/forgot-password", response_model=PasswordResetResponse)
def forgot_password(data: PasswordResetRequest, request: Request, db=Depends(get_db)):
    from app.services.recovery_service import start
    return start(db, data, request.client.host if request.client else 'unknown')


@auth_bp.post("/recovery/verify")
def verify_recovery(data: RecoveryCodeRequest, db=Depends(get_db)):
    from app.services.recovery_service import confirm
    return confirm(db, data)


@auth_bp.post("/reset-password", status_code=status.HTTP_200_OK)
async def reset_password(data: "ResetPasswordBody", db=Depends(get_db)):
    'Reset password'
    auth_service = AuthService(db)

    try:
        auth_service.reset_password(data.token, data.new_password)
        return {"message": "Password reset successfully"}
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        )


async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db=Depends(get_db),
):
    'Get the current user.'
    auth_service = AuthService(db)
    payload = auth_service.decode_token(token)

    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    email = payload.get("sub")
    if email is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = auth_service.get_user_by_email(email)
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_version = payload.get("ver")
    if token_version != (user.token_version or 0):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail='Your session expired. Sign in again.',
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.utcnow()

    active_session = db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.session_token_hash == token_hash,
        UserSession.revoked_at.is_(None),
        UserSession.expires_at > now,
    ).first()

    if active_session is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer active. Sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    from app.models.user import CustomerAccount
    account = db.get(CustomerAccount, user.customer_account_id)
    if not account or account.status != "active":
        raise HTTPException(status_code=401, detail='Your workspace is suspended.')
    return user


@auth_bp.get("/me", response_model=UserResponse)
async def get_me(current_user=Depends(get_current_user)):
    """Return the authenticated user's current server-side profile."""
    return AuthService.user_response(current_user)


@auth_bp.get("/sessions", response_model=list[UserSessionResponse])
async def get_sessions(
    request: Request,
    current_user=Depends(get_current_user),
    db=Depends(get_db),
):
    """List active sessions for the current user."""

    token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    current_token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.utcnow()

    sessions = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == current_user.id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .order_by(UserSession.last_seen_at.desc())
        .all()
    )

    return [
        UserSessionResponse(
            id=session.id,
            device_name=session.device_name,
            browser=session.browser,
            ip_address=session.ip_address,
            created_at=session.created_at,
            last_seen_at=session.last_seen_at,
            expires_at=session.expires_at,
            is_current=session.session_token_hash == current_token_hash,
        )
        for session in sessions
    ]

@auth_bp.delete("/sessions/{session_id}")
async def revoke_session(
    session_id: int,
    request: Request,
    current_user=Depends(get_current_user),
    db=Depends(get_db),
):
    """Revoke one session belonging to the current user."""

    token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    current_token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    session = (
        db.query(UserSession)
        .filter(
            UserSession.id == session_id,
            UserSession.user_id == current_user.id,
            UserSession.revoked_at.is_(None),
        )
        .first()
    )

    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found or already revoked.",
        )

    if session.session_token_hash == current_token_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use sign out to end your current session.",
        )

    session.revoked_at = datetime.utcnow()
    db.commit()

    return {"message": "Session revoked successfully."}


@auth_bp.post("/sessions/revoke-others")
async def revoke_other_sessions(
    request: Request,
    current_user=Depends(get_current_user),
    db=Depends(get_db),
):
    """Revoke all other sessions while keeping the current one active."""

    token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    current_token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.utcnow()

    sessions = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == current_user.id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
            UserSession.session_token_hash != current_token_hash,
        )
        .all()
    )

    for session in sessions:
        session.revoked_at = now

    db.commit()

    return {
        "message": "Other sessions revoked successfully.",
        "revoked_count": len(sessions),
    }

@auth_bp.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    current_user=Depends(get_current_user),
    db=Depends(get_db),
):
    """Revoke only the current device session."""

    token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    session = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == current_user.id,
            UserSession.session_token_hash == token_hash,
            UserSession.revoked_at.is_(None),
        )
        .first()
    )

    if session is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer active. Sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    session.revoked_at = datetime.utcnow()
    db.commit()
    return None


async def get_current_active_user(
    current_user=Depends(get_current_user),
):
    'Get the active user.'
    if not current_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user",
        )

    return current_user


def get_current_superuser(
    current_user=Depends(get_current_active_user),
):
    'Get the platform administrator.'
    if not current_user.is_superuser or current_user.role != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions",
        )

    return current_user
