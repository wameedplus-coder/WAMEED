"""
Test cases for authentication endpoints.
"""
import pytest
import hashlib
import uuid
from datetime import datetime
from fastapi import status
from app.schemas.user import UserCreate
from app.models.user import User, UserSession


def add_legacy_active_session(db, user, device_name="Legacy device"):
    from app.services.auth_service import AuthService

    session = AuthService(db)._issue_login_session(
        user=user,
        device_id_hash=hashlib.sha256(device_name.encode()).hexdigest(),
        device_name=device_name,
        browser="Chrome",
        ip_address="127.0.0.1",
        remember_me=True,
        now=datetime.utcnow(),
    )
    db.commit()
    return session.access_token

def test_register_user(client, db):
    """Test user registration."""
    user_data = UserCreate(
        email="newuser@example.com",
        username="newuser",
        password="password123"
    )
    
    response = client.post(
        "/api/auth/register",
        json=user_data.dict()
    )
    
    assert response.status_code == status.HTTP_201_CREATED
    data = response.json()
    assert data["email"] == user_data.email
    assert data["username"] == user_data.username
    assert "id" in data
    assert "hashed_password" not in data


def test_register_duplicate_email(client, test_user):
    """Test registration with duplicate email."""
    user_data = UserCreate(
        email=test_user.email,
        username="anotheruser",
        password="password123"
    )
    
    response = client.post(
        "/api/auth/register",
        json=user_data.dict()
    )
    
    assert response.status_code == status.HTTP_400_BAD_REQUEST


def test_register_duplicate_username(client, test_user):
    """Test registration with duplicate username."""
    user_data = UserCreate(
        email="another@example.com",
        username=test_user.username,
        password="password123"
    )
    
    response = client.post(
        "/api/auth/register",
        json=user_data.dict()
    )
    
    assert response.status_code == status.HTTP_400_BAD_REQUEST


def test_login_success(client, test_user):
    """Test successful login."""
    response = client.post(
        "/api/auth/login",
        json={
            "email": test_user.email,
            "password": "testpass123"
        }
    )

    assert response.status_code == status.HTTP_200_OK
    data = response.json()
    assert "access_token" in data
    assert "token_type" in data
    assert data["token_type"] == "bearer"
    assert "user" in data
    assert data["user"]["email"] == test_user.email


def test_login_wrong_password(client, test_user):
    """Test login with wrong password."""
    response = client.post(
        "/api/auth/login",
        json={
            "email": test_user.email,
            "password": "wrongpassword"
        }
    )

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


def test_login_nonexistent_user(client):
    """Test login with non-existent user."""
    response = client.post(
        "/api/auth/login",
        json={
            "email": "nonexistent@example.com",
            "password": "password123"
        }
    )

    assert response.status_code == status.HTTP_401_UNAUTHORIZED
from datetime import datetime, timedelta
from app.models.user import User
from app.services.auth_service import AuthService


def test_expired_access_token(client, db, test_user):
    user = db.query(User).filter(
        User.email == test_user.email
    ).first()

    auth_service = AuthService(db)

    expired_token = auth_service.create_access_token(
        data={
            "sub": user.email,
            "ver": user.token_version or 0,
        },
        expires_delta=timedelta(seconds=-10),
    )

    response = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )

    assert response.status_code == 401


def test_login_creates_user_session(client, db, test_user):
    """Test that successful login creates a device session."""

    response = client.post(
        "/api/auth/login",
        json={
            "email": test_user.email,
            "password": "testpass123",
            "remember_me": True,
        },
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36"
        },
    )

    assert response.status_code == 200

    session = db.query(UserSession).filter(
        UserSession.user_id == test_user.id
    ).first()

    assert session is not None
    assert session.device_name == "Mac"
    assert session.browser == "Chrome"
    assert session.ip_address is not None
    assert len(session.session_token_hash) == 64
    assert session.expires_at > session.created_at
    assert session.revoked_at is None

def test_login_from_second_device_requires_confirmation(client, db, test_user):
    """A new device must confirm before replacing the active device."""
    first_device = str(uuid.uuid4())
    second_device = str(uuid.uuid4())

    first_response = client.post(
        "/api/auth/login",
        json={"email": test_user.email, "password": "testpass123"},
        headers={"X-Device-ID": first_device,
                 "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/120.0"},
    )
    assert first_response.status_code == 200

    second_response = client.post(
        "/api/auth/login",
        json={"email": test_user.email, "password": "testpass123"},
        headers={"X-Device-ID": second_device,
                 "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0"},
    )
    assert second_response.status_code == 409
    assert second_response.json()["requires_device_confirmation"] is True

    sessions = db.query(UserSession).filter(
        UserSession.user_id == test_user.id
    ).all()

    assert len(sessions) == 1
    assert sessions[0].revoked_at is None



def test_revoked_session_is_rejected(client, db, test_user):
    """Test that a revoked session cannot access protected endpoints."""

    login_response = client.post(
        "/api/auth/login",
        json={"email": test_user.email, "password": "testpass123"},
    )
    assert login_response.status_code == 200

    token = login_response.json()["access_token"]

    session = db.query(UserSession).filter(
        UserSession.user_id == test_user.id
    ).first()
    assert session is not None

    session.revoked_at = datetime.utcnow()
    db.commit()

    response = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Session is no longer active. Sign in again."


def test_token_without_registered_session_is_rejected(client, db, test_user):
    """Test that a valid token without a registered session is rejected."""

    user = db.query(User).filter(User.id == test_user.id).first()
    auth_service = AuthService(db)

    token = auth_service.create_access_token(
        data={
            "sub": user.email,
            "ver": user.token_version or 0,
        },
        expires_delta=timedelta(hours=1),
    )

    response = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Session is no longer active. Sign in again."


def test_list_active_sessions(client, test_user, db):
    login_response = client.post(
        "/api/auth/login",
        json={
            "email": "test@example.com",
            "password": "testpass123",
            "remember_me": False,
        },
    )
    assert login_response.status_code == 200

    token = login_response.json()["access_token"]

    response = client.get(
        "/api/auth/sessions",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    sessions = response.json()
    assert len(sessions) == 1
    assert sessions[0]["is_current"] is True
    assert sessions[0]["device_name"] == "Unknown" or sessions[0]["device_name"]


def test_list_sessions_requires_authentication(client):
    response = client.get("/api/auth/sessions")
    assert response.status_code == 401

def test_revoke_other_sessions_keeps_current_session(client, test_user, db):
    login_payload = {
        "email": "test@example.com",
        "password": "testpass123",
        "remember_me": True,
    }

    first_login = client.post("/api/auth/login", json=login_payload)
    assert first_login.status_code == 200
    current_token = first_login.json()["access_token"]
    user = db.query(User).filter(User.id == test_user.id).one()
    other_token = add_legacy_active_session(db, user)

    response = client.post(
        "/api/auth/sessions/revoke-others",
        headers={"Authorization": f"Bearer {current_token}"},
    )

    assert response.status_code == 200
    assert response.json()["revoked_count"] == 1

    current_check = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {current_token}"},
    )
    other_check = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {other_token}"},
    )

    assert current_check.status_code == 200
    assert other_check.status_code == 401


def test_revoke_specific_session(client, test_user, db):
    login_payload = {
        "email": "test@example.com",
        "password": "testpass123",
        "remember_me": True,
    }

    first_login = client.post("/api/auth/login", json=login_payload)
    assert first_login.status_code == 200
    current_token = first_login.json()["access_token"]
    user = db.query(User).filter(User.id == test_user.id).one()
    other_token = add_legacy_active_session(db, user)

    other_hash = hashlib.sha256(
        other_token.encode("utf-8")
    ).hexdigest()

    other_session = (
        db.query(UserSession)
        .filter(UserSession.session_token_hash == other_hash)
        .first()
    )

    assert other_session is not None

    response = client.delete(
        f"/api/auth/sessions/{other_session.id}",
        headers={"Authorization": f"Bearer {current_token}"},
    )

    assert response.status_code == 200

    current_check = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {current_token}"},
    )
    other_check = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {other_token}"},
    )

    assert current_check.status_code == 200
    assert other_check.status_code == 401

def test_logout_revokes_only_current_session(client, test_user, db):
    """Logging out on one device must preserve other active devices."""

    payload = {
        "email": test_user.email,
        "password": "testpass123",
        "remember_me": True,
    }

    first_login = client.post("/api/auth/login", json=payload)
    assert first_login.status_code == 200
    current_token = first_login.json()["access_token"]
    user = db.query(User).filter(User.id == test_user.id).one()
    other_token = add_legacy_active_session(db, user)

    current_hash = hashlib.sha256(current_token.encode("utf-8")).hexdigest()
    other_hash = hashlib.sha256(other_token.encode("utf-8")).hexdigest()

    current_session = db.query(UserSession).filter(
        UserSession.session_token_hash == current_hash
    ).first()
    other_session = db.query(UserSession).filter(
        UserSession.session_token_hash == other_hash
    ).first()

    assert current_session is not None
    assert other_session is not None

    logout_response = client.post(
        "/api/auth/logout",
        headers={"Authorization": f"Bearer {current_token}"},
    )
    assert logout_response.status_code == 204

    db.refresh(current_session)
    db.refresh(other_session)

    assert current_session.revoked_at is not None
    assert other_session.revoked_at is None

    current_check = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {current_token}"},
    )
    other_check = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {other_token}"},
    )

    assert current_check.status_code == 401
    assert other_check.status_code == 200
