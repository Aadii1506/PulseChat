import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import hash_password
from .db import get_db, settings
from .models import PasswordResetToken, User, utcnow

router = APIRouter(prefix="/auth", tags=["auth"])


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str
    newPassword: str = Field(min_length=6, max_length=128)


def build_reset_url(token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/reset-password/{token}"


async def get_valid_reset_token(db: AsyncSession, token: str) -> PasswordResetToken:
    reset = await db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token == token)
    )

    if not reset:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")

    if reset.used_at is not None:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")

    if reset.expires_at <= utcnow():
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")

    return reset


@router.post("/forgot-password")
async def forgot_password(
    data: ForgotPasswordIn,
    db: AsyncSession = Depends(get_db),
):
    email = data.email.lower().strip()

    generic_response = {
        "ok": True,
        "message": "If an account exists for that email, a password reset link has been generated."
    }

    user = await db.scalar(select(User).where(User.email == email))
    if not user:
        return generic_response

    # invalidate previous unused tokens for this user
    existing_tokens = (
        await db.scalars(
            select(PasswordResetToken).where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None)
            )
        )
    ).all()

    now = utcnow()
    for t in existing_tokens:
        t.used_at = now

    raw_token = secrets.token_urlsafe(32)

    reset_token = PasswordResetToken(
        user_id=user.id,
        token=raw_token,
        expires_at=now + timedelta(minutes=30),
    )
    db.add(reset_token)
    await db.commit()

    reset_url = build_reset_url(raw_token)

    print("\n========== PASSWORD RESET LINK ==========")
    print(reset_url)
    print("=========================================\n")

    return {
        **generic_response,
        "devResetUrl": reset_url
    }


@router.get("/reset-password/{token}/validate")
async def validate_reset_password_token(
    token: str,
    db: AsyncSession = Depends(get_db),
):
    await get_valid_reset_token(db, token)
    return {"ok": True, "valid": True}


@router.post("/reset-password")
async def reset_password(
    data: ResetPasswordIn,
    db: AsyncSession = Depends(get_db),
):
    reset = await get_valid_reset_token(db, data.token)

    user = await db.get(User, reset.user_id)
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")

    user.password_hash = hash_password(data.newPassword)
    reset.used_at = utcnow()

    # invalidate any other remaining active reset tokens for same user
    other_tokens = (
        await db.scalars(
            select(PasswordResetToken).where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None),
                PasswordResetToken.id != reset.id,
            )
        )
    ).all()

    now = utcnow()
    for t in other_tokens:
        t.used_at = now

    await db.commit()

    return {
        "ok": True,
        "message": "Password reset successful. You can now login with your new password."
    }