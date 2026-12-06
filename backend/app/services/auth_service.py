import hashlib
import secrets
from datetime import datetime, timedelta
from typing import Optional
from sqlalchemy.orm import Session
from passlib.context import CryptContext
from jose import JWTError, jwt

from app.models.user import User, UserSession, LoginDeviceChallenge
from app.models.user import CustomerAccount
from app.config import settings
from app.schemas.token import Token, TokenData, PasswordResetRequest, PasswordResetResponse
from app.schemas.user import UserCreate, UserResponse

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
SECRET_KEY = settings.SECRET_KEY
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30
RESET_TOKEN_EXPIRE_MINUTES = 15


class AuthService:
    def __init__(self, db: Session):
        self.db = db

    def get_password_hash(self, password: str) -> str:
        if len(password.encode()) > 72:
            raise ValueError('Password exceeds the 72-byte limit.')
        return pwd_context.hash(password)

    def verify_password(self, plain_password: str, hashed_password: str) -> bool:
        if len(plain_password.encode()) > 72:
            return False
        return pwd_context.verify(plain_password, hashed_password)

    def create_access_token(self, data: dict, expires_delta: Optional[timedelta] = None) -> str:
        to_encode = data.copy()
        to_encode["jti"] = secrets.token_urlsafe(16)
        if expires_delta:
            expire = datetime.utcnow() + expires_delta
        else:
            expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
        to_encode.update({"exp": expire})
        encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
        return encoded_jwt

    def decode_token(self, token: str) -> Optional[dict]:
        """Decode a JWT token and return the payload."""
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            return payload
        except JWTError:
            return None

    def create_reset_token(self, email: str) -> str:
        import secrets
        return secrets.token_urlsafe(32)

    def save_reset_token(self, token: str, email: str, commit: bool = True, phone: str | None = None):
        import hashlib
        from app.models.user import PasswordReset
        user = self.get_user_by_email(email)
        if not user:
            return
        self.db.query(PasswordReset).filter(PasswordReset.user_id == user.id, PasswordReset.used_at.is_(None)).update({"used_at": datetime.utcnow()})
        self.db.add(PasswordReset(user_id=user.id, issued_email=user.email, issued_phone=phone, user_version=user.token_version, token_hash=hashlib.sha256(token.encode()).hexdigest(), expires_at=datetime.utcnow() + timedelta(minutes=15)))
        if commit:
            self.db.commit()

    def reset_password(self, token: str, new_password: str) -> bool:
        import hashlib
        from app.models.user import PasswordReset
        if len(new_password) < 10 or len(new_password.encode()) > 72:
            raise ValueError('Password must contain at least 10 characters and no more than 72 bytes.')
        now = datetime.utcnow()
        entry = self.db.query(PasswordReset).filter(PasswordReset.token_hash == hashlib.sha256(token.encode()).hexdigest(), PasswordReset.used_at.is_(None), PasswordReset.expires_at > now).first()
        if not entry:
            raise ValueError("Invalid or expired reset token")
        user = self.get_user_by_id(entry.user_id)
        if not user or not user.is_active or (entry.issued_email is not None and entry.issued_email != user.email) or (entry.user_version is not None and entry.user_version != user.token_version) or (entry.issued_phone is not None and (entry.issued_phone != user.phone or not user.phone_verified_at)):
            raise ValueError("Invalid or expired reset token")
        # A conditional update prevents two requests from consuming the same token.
        claimed = self.db.query(PasswordReset).filter(PasswordReset.id == entry.id, PasswordReset.used_at.is_(None)).update({"used_at": now})
        if not claimed:
            self.db.rollback()
            raise ValueError("Invalid or expired reset token")
        user = self.get_user_by_id(entry.user_id)
        user.hashed_password = self.get_password_hash(new_password)
        user.token_version = (user.token_version or 0) + 1
        user.failed_login_attempts = 0
        user.locked_until = None
        self.db.query(UserSession).filter(
            UserSession.user_id == user.id,
            UserSession.revoked_at.is_(None),
        ).update({"revoked_at": now}, synchronize_session=False)
        self.db.query(PasswordReset).filter(PasswordReset.user_id == user.id, PasswordReset.used_at.is_(None)).update({"used_at": now})
        from app.models.user import RecoveryRequest, AuditLog
        self.db.query(RecoveryRequest).filter(RecoveryRequest.user_id == user.id, RecoveryRequest.used_at.is_(None)).update({"used_at": now})
        self.db.add(AuditLog(actor_user_id=user.id, customer_account_id=user.customer_account_id, action="password.recovered", target_type="user", target_id=str(user.id)))
        self.db.commit()
        return True

    def register_user(self, user_data: UserCreate) -> UserResponse:
        """Register a new user."""
        existing_user = self.get_user_by_email(user_data.email)
        if existing_user:
            raise ValueError("Email already registered")

        existing_username = self.get_user_by_username(user_data.username)
        if existing_username:
            raise ValueError("Username already taken")

        user = User(
            email=user_data.email,
            username=user_data.username,
            hashed_password=self.get_password_hash(user_data.password),
            role="admin",
            phone=user_data.phone,
        )
        self.db.add(user)
        self.db.flush()

        account = CustomerAccount(name=user_data.username, owner_user_id=user.id)
        self.db.add(account)
        self.db.flush()
        user.customer_account_id = account.id
        self.db.commit()
        self.db.refresh(user)

        return self.user_response(user)

    @staticmethod
    def user_response(user: User) -> UserResponse:
        return UserResponse.model_validate(user)

    @staticmethod
    def _device_metadata(user_agent: str | None) -> tuple[str, str]:
        ua = (user_agent or "").lower()

        if "edg/" in ua:
            browser = "Edge"
        elif "firefox/" in ua:
            browser = "Firefox"
        elif "chrome/" in ua:
            browser = "Chrome"
        elif "safari/" in ua:
            browser = "Safari"
        else:
            browser = "Unknown"

        if "iphone" in ua:
            device_name = "iPhone"
        elif "android" in ua:
            device_name = "Android"
        elif "macintosh" in ua or "mac os" in ua:
            device_name = "Mac"
        elif "windows" in ua:
            device_name = "Windows"
        elif "linux" in ua:
            device_name = "Linux"
        else:
            device_name = "Unknown"

        return device_name, browser

    def _issue_login_session(
        self,
        user: User,
        device_id_hash: str,
        device_name: str,
        browser: str,
        ip_address: str | None,
        remember_me: bool,
        now: datetime,
    ) -> Token:
        duration = timedelta(days=14) if remember_me else timedelta(hours=8)

        access_token = self.create_access_token(
            data={
                "sub": user.email,
                "role": user.role,
                "ver": user.token_version or 0,
            },
            expires_delta=duration,
        )

        session = UserSession(
            user_id=user.id,
            session_token_hash=hashlib.sha256(
                access_token.encode("utf-8")
            ).hexdigest(),
            device_id_hash=device_id_hash,
            device_name=device_name,
            browser=browser,
            ip_address=ip_address,
            created_at=now,
            last_seen_at=now,
            expires_at=now + duration,
        )

        user.failed_login_attempts = 0
        user.locked_until = None
        user.last_login_at = now
        self.db.add(session)

        return Token(
            access_token=access_token,
            token_type="bearer",
            user=self.user_response(user),
        )

    def authenticate_user(
        self,
        username: str,
        password: str,
        remember_me: bool = False,
        ip_address: str | None = None,
        user_agent: str | None = None,
        device_id: str | None = None,
    ) -> Token | dict:
        """Authenticate credentials and enforce one active device per account."""

        user = self.get_user_by_email(username) or self.get_user_by_username(username)
        now = datetime.utcnow()

        if user and user.locked_until and user.locked_until > now:
            raise ValueError(
                "Sign-in is temporarily locked after unsuccessful attempts. Try again later."
            )

        if not user or not self.verify_password(password, user.hashed_password):
            if user:
                user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
                if user.failed_login_attempts >= 5:
                    user.locked_until = now + timedelta(minutes=15)
                self.db.commit()
            raise ValueError("Invalid credentials")

        account = self.db.get(CustomerAccount, user.customer_account_id)
        if not account or account.status != "active":
            raise ValueError("Your workspace is suspended.")

        if not user.is_active:
            raise ValueError(
                "Your account is suspended. Contact the platform administrator."
            )

        if not device_id:
            raise ValueError("This browser does not have a valid device identifier. Refresh the page and try again.")

        device_id_hash = hashlib.sha256(
            device_id.encode("utf-8")
        ).hexdigest()

        device_name, browser = self._device_metadata(user_agent)

        active_sessions = (
            self.db.query(UserSession)
            .filter(
                UserSession.user_id == user.id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
            .order_by(UserSession.last_seen_at.desc())
            .all()
        )

        other_sessions = [
            session for session in active_sessions
            if session.device_id_hash != device_id_hash
        ]

        if other_sessions:
            current_device_session = next(
                (
                    session for session in active_sessions
                    if session.device_id_hash == device_id_hash
                ),
                None,
            )

            if current_device_session is None:
                challenge_token = secrets.token_urlsafe(32)
                challenge = LoginDeviceChallenge(
                    user_id=user.id,
                    challenge_hash=hashlib.sha256(
                        challenge_token.encode("utf-8")
                    ).hexdigest(),
                    device_id_hash=device_id_hash,
                    device_name=device_name,
                    browser=browser,
                    ip_address=ip_address,
                    remember_me=remember_me,
                    created_at=now,
                    expires_at=now + timedelta(minutes=5),
                )
                self.db.add(challenge)
                self.db.commit()

                previous_session = other_sessions[0]

                return {
                    "requires_device_confirmation": True,
                    "challenge_token": challenge_token,
                    "device": {
                        "device_name": previous_session.device_name or "Unknown",
                        "browser": previous_session.browser or "Unknown",
                        "last_seen_at": previous_session.last_seen_at.isoformat()
                        if previous_session.last_seen_at else None,
                    },
                }

        # Replace any previous session belonging to this same browser/device.
        for session in active_sessions:
            if session.device_id_hash == device_id_hash:
                session.revoked_at = now

        result = self._issue_login_session(
            user=user,
            device_id_hash=device_id_hash,
            device_name=device_name,
            browser=browser,
            ip_address=ip_address,
            remember_me=remember_me,
            now=now,
        )

        self.db.commit()
        self.db.refresh(user)
        return result

    def confirm_device_login(
        self,
        challenge_token: str,
        password: str,
        device_id: str,
    ) -> Token:
        """Consume a one-time challenge and move the account to this device."""

        now = datetime.utcnow()
        challenge_hash = hashlib.sha256(
            challenge_token.encode("utf-8")
        ).hexdigest()
        device_id_hash = hashlib.sha256(
            device_id.encode("utf-8")
        ).hexdigest()

        challenge = (
            self.db.query(LoginDeviceChallenge)
            .filter(
                LoginDeviceChallenge.challenge_hash == challenge_hash,
            )
            .with_for_update()
            .first()
        )

        if (
            challenge is None
            or challenge.used_at is not None
            or challenge.expires_at <= now
            or challenge.device_id_hash != device_id_hash
        ):
            raise ValueError("This sign-in confirmation has expired or is invalid. Try signing in again.")

        user = (
            self.db.query(User)
            .filter(User.id == challenge.user_id)
            .with_for_update()
            .first()
        )

        if not user or not user.is_active:
            raise ValueError("Your account is suspended. Contact the platform administrator.")

        if user.locked_until and user.locked_until > now:
            raise ValueError("Sign-in is temporarily locked. Try again later.")

        if not self.verify_password(password, user.hashed_password):
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= 5:
                user.locked_until = now + timedelta(minutes=15)
            self.db.commit()
            raise ValueError("Invalid credentials")

        account = self.db.get(CustomerAccount, user.customer_account_id)
        if not account or account.status != "active":
            raise ValueError("Your workspace is suspended.")

        challenge.used_at = now

        active_sessions = (
            self.db.query(UserSession)
            .filter(
                UserSession.user_id == user.id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
            .all()
        )
        for session in active_sessions:
            session.revoked_at = now

        result = self._issue_login_session(
            user=user,
            device_id_hash=challenge.device_id_hash,
            device_name=challenge.device_name or "Unknown",
            browser=challenge.browser or "Unknown",
            ip_address=challenge.ip_address,
            remember_me=challenge.remember_me,
            now=now,
        )

        self.db.commit()
        self.db.refresh(user)
        return result

    def cancel_device_login(
        self,
        challenge_token: str,
        device_id: str,
    ) -> bool:
        """Invalidate a pending challenge without affecting the active session."""

        challenge_hash = hashlib.sha256(
            challenge_token.encode("utf-8")
        ).hexdigest()
        device_id_hash = hashlib.sha256(
            device_id.encode("utf-8")
        ).hexdigest()

        challenge = (
            self.db.query(LoginDeviceChallenge)
            .filter(
                LoginDeviceChallenge.challenge_hash == challenge_hash,
                LoginDeviceChallenge.device_id_hash == device_id_hash,
                LoginDeviceChallenge.used_at.is_(None),
            )
            .with_for_update()
            .first()
        )

        if challenge is None:
            raise ValueError("This sign-in confirmation is invalid or has already expired.")

        challenge.used_at = datetime.utcnow()
        self.db.commit()
        return True

    def get_user_by_email(self, email: str) -> Optional[User]:
        """Get user by email."""
        return self.db.query(User).filter(User.email == email).first()

    def get_user_by_username(self, username: str) -> Optional[User]:
        """Get user by username."""
        return self.db.query(User).filter(User.username == username).first()

    def get_user_by_id(self, user_id: int) -> Optional[User]:
        """Get user by ID."""
        return self.db.query(User).filter(User.id == user_id).first()
