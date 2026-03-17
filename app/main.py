from __future__ import annotations
from .password_reset import router as password_reset_router
import secrets
import uuid
from contextlib import asynccontextmanager
from datetime import timedelta, datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import (
    Depends,
    FastAPI,
    File,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .auth import (
    create_access_token,
    get_current_user,
    get_user_from_token,
    hash_password,
    verify_password,
)
from .db import Base, SessionLocal, engine, get_db, settings
from .models import (
    Conversation,
    ConversationParticipant,
    ConversationType,
    GroupInvite,
    Message,
    ParticipantRole,
    User,
    utcnow,
)
from .redis_bus import RedisBus
from .ws_manager import ConnectionManager


manager = ConnectionManager()
redis_bus = RedisBus()


def ensure_upload_dirs():
    Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    (Path(settings.UPLOAD_DIR) / "avatars").mkdir(parents=True, exist_ok=True)


ensure_upload_dirs()


def to_iso(dt: datetime | None):
    return dt.isoformat() if dt else None


def parse_iso_datetime(value: str) -> datetime:
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def avatar_public_url(file_name: str) -> str:
    return f"/uploads/avatars/{file_name}"


def build_invite_url(token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/join/{token}"


def user_to_dict(user: User):
    return {
        "id": user.id,
        "email": user.email,
        "displayName": user.display_name,
        "avatarUrl": user.avatar_url,
        "createdAt": to_iso(user.created_at),
    }


def participant_to_dict(p: ConversationParticipant):
    return {
        "id": p.id,
        "userId": p.user_id,
        "role": p.role.value if p.role else "MEMBER",
        "joinedAt": to_iso(p.joined_at),
        "lastReadAt": to_iso(p.last_read_at),
        "user": user_to_dict(p.user),
    }


def reply_summary_to_dict(m: Message | None):
    if not m:
        return None

    return {
        "id": m.id,
        "senderId": m.sender_id,
        "body": "This message was deleted" if m.deleted_for_everyone else m.body,
        "deletedForEveryone": bool(m.deleted_for_everyone),
        "sender": {
            "id": m.sender.id,
            "displayName": m.sender.display_name,
        } if m.sender else None,
    }


def message_to_dict(m: Message):
    return {
        "id": m.id,
        "conversationId": m.conversation_id,
        "senderId": m.sender_id,
        "body": m.body,
        "clientMessageId": m.client_message_id,
        "createdAt": to_iso(m.created_at),
        "editedAt": to_iso(m.edited_at),
        "deletedForEveryone": bool(m.deleted_for_everyone),
        "deletedAt": to_iso(m.deleted_at),
        "replyTo": reply_summary_to_dict(m.reply_to),
        "sender": {
            "id": m.sender.id,
            "displayName": m.sender.display_name,
            "avatarUrl": m.sender.avatar_url,
        } if m.sender else None,
    }


def invite_to_dict(invite: GroupInvite):
    return {
        "id": invite.id,
        "conversationId": invite.conversation_id,
        "token": invite.token,
        "inviteUrl": build_invite_url(invite.token),
        "createdByUserId": invite.created_by_user_id,
        "createdAt": to_iso(invite.created_at),
        "expiresAt": to_iso(invite.expires_at),
        "revokedAt": to_iso(invite.revoked_at),
        "useCount": invite.use_count,
    }


def is_group_manager(participant: ConversationParticipant | None) -> bool:
    return bool(participant and participant.role in {ParticipantRole.OWNER, ParticipantRole.ADMIN})


def is_group_owner(participant: ConversationParticipant | None) -> bool:
    return bool(participant and participant.role == ParticipantRole.OWNER)


def can_remove_target(actor: ConversationParticipant, target: ConversationParticipant) -> bool:
    if actor.user_id == target.user_id:
        return True
    if actor.role == ParticipantRole.OWNER:
        return True
    if actor.role == ParticipantRole.ADMIN and target.role == ParticipantRole.MEMBER:
        return True
    return False


async def ensure_participant(db: AsyncSession, user_id: str, conversation_id: str):
    return await db.scalar(
        select(ConversationParticipant).where(
            ConversationParticipant.user_id == user_id,
            ConversationParticipant.conversation_id == conversation_id,
        )
    )


async def count_group_owners(db: AsyncSession, conversation_id: str) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(ConversationParticipant)
        .where(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.role == ParticipantRole.OWNER,
        )
    )
    return int(count or 0)


async def count_group_members(db: AsyncSession, conversation_id: str) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(ConversationParticipant)
        .where(ConversationParticipant.conversation_id == conversation_id)
    )
    return int(count or 0)


async def get_last_message(db: AsyncSession, conversation_id: str):
    return await db.scalar(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .options(
            selectinload(Message.sender),
            selectinload(Message.reply_to).selectinload(Message.sender),
        )
        .order_by(Message.created_at.desc())
        .limit(1)
    )


async def get_peer_user_ids(db: AsyncSession, user_id: str) -> list[str]:
    conversation_ids_subquery = (
        select(ConversationParticipant.conversation_id)
        .where(ConversationParticipant.user_id == user_id)
    )

    result = await db.scalars(
        select(ConversationParticipant.user_id)
        .where(
            ConversationParticipant.conversation_id.in_(conversation_ids_subquery),
            ConversationParticipant.user_id != user_id,
        )
        .distinct()
    )
    return list(result.all())


async def load_conversation(db: AsyncSession, conversation_id: str):
    result = await db.execute(
        select(Conversation)
        .where(Conversation.id == conversation_id)
        .options(
            selectinload(Conversation.participants).selectinload(ConversationParticipant.user)
        )
    )
    return result.scalar_one_or_none()


async def load_message(db: AsyncSession, message_id: str):
    return await db.scalar(
        select(Message)
        .where(Message.id == message_id)
        .options(
            selectinload(Message.sender),
            selectinload(Message.reply_to).selectinload(Message.sender),
        )
    )


async def conversation_to_dict(db: AsyncSession, conversation: Conversation):
    last_message = await get_last_message(db, conversation.id)
    return {
        "id": conversation.id,
        "type": conversation.type.value,
        "title": conversation.title,
        "directKey": conversation.direct_key,
        "createdAt": to_iso(conversation.created_at),
        "updatedAt": to_iso(conversation.updated_at),
        "participants": [participant_to_dict(p) for p in conversation.participants],
        "lastMessage": message_to_dict(last_message) if last_message else None,
    }


async def get_active_invite(db: AsyncSession, token: str) -> GroupInvite:
    invite = await db.scalar(select(GroupInvite).where(GroupInvite.token == token))

    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")
    if invite.revoked_at:
        raise HTTPException(status_code=410, detail="Invite revoked")
    if invite.expires_at and invite.expires_at <= utcnow():
        raise HTTPException(status_code=410, detail="Invite expired")

    return invite


async def handle_redis_event(payload: dict):
    event = payload.get("event")
    data = payload.get("data", {})
    target_user_ids = payload.get("targetUserIds", [])
    conversation_id = payload.get("conversationId")
    exclude_user_id = payload.get("excludeUserId")

    if event == "conversation:new":
        new_conversation_id = data.get("id")
        for user_id in target_user_ids:
            if new_conversation_id:
                await manager.join_user_sockets_to_conversation(user_id, new_conversation_id)
            await manager.send_to_user(user_id, {"event": event, "data": data})
        return

    if event == "conversation:removed":
        for user_id in target_user_ids:
            if conversation_id:
                await manager.leave_user_sockets_from_conversation(user_id, conversation_id)
            await manager.send_to_user(user_id, {"event": event, "data": data})
        return

    if event in {"conversation:updated", "user:online", "user:offline"}:
        for user_id in target_user_ids:
            await manager.send_to_user(user_id, {"event": event, "data": data})
        return

    if conversation_id:
        await manager.broadcast_conversation(
            conversation_id,
            {"event": event, "data": data},
            exclude_user_id=exclude_user_id,
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_upload_dirs()

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    await redis_bus.connect()
    await redis_bus.start_listener(handle_redis_event)

    try:
        yield
    finally:
        await redis_bus.close()
        await engine.dispose()


app = FastAPI(
    title="Realtime Chat Backend",
    lifespan=lifespan,
)
app.include_router(password_reset_router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.CORS_ORIGIN.split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    displayName: str = Field(min_length=1)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UpdateMeIn(BaseModel):
    displayName: str | None = None
    email: EmailStr | None = None


class ConversationCreateIn(BaseModel):
    type: Literal["DIRECT", "GROUP"] = "DIRECT"
    title: str | None = None
    participantIds: list[str] = Field(default_factory=list)


class GroupMembersAddIn(BaseModel):
    userIds: list[str] = Field(default_factory=list)


class GroupMemberRoleUpdateIn(BaseModel):
    role: Literal["OWNER", "ADMIN", "MEMBER"]


class CreateInviteIn(BaseModel):
    expiresInHours: int = Field(default=24 * 7, ge=1, le=24 * 30)


class MessageEditIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


@app.get("/health")
async def health():
    return {"ok": True}


@app.post("/auth/register")
async def register(data: RegisterIn, db: AsyncSession = Depends(get_db)):
    email = data.email.lower().strip()
    display_name = data.displayName.strip()

    existing = await db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(status_code=409, detail="Email already exists")

    user = User(
        email=email,
        password_hash=hash_password(data.password),
        display_name=display_name,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user)
    return {"token": token, "user": user_to_dict(user)}


@app.post("/auth/login")
async def login(data: LoginIn, db: AsyncSession = Depends(get_db)):
    email = data.email.lower().strip()
    user = await db.scalar(select(User).where(User.email == email))

    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    token = create_access_token(user)
    return {"token": token, "user": user_to_dict(user)}


@app.get("/me")
async def get_me(current_user: User = Depends(get_current_user)):
    return user_to_dict(current_user)


@app.patch("/me")
async def update_me(
    data: UpdateMeIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, current_user.id)
    changed = False

    if data.displayName is not None:
        display_name = data.displayName.strip()
        if not display_name:
            raise HTTPException(status_code=400, detail="displayName cannot be empty")
        if user.display_name != display_name:
            user.display_name = display_name
            changed = True

    if data.email is not None:
        email = data.email.lower().strip()
        if user.email != email:
            existing = await db.scalar(select(User).where(User.email == email))
            if existing and existing.id != user.id:
                raise HTTPException(status_code=409, detail="Email already exists")
            user.email = email
            changed = True

    if changed:
        await db.commit()
        await db.refresh(user)

    token = create_access_token(user)
    return {"token": token, "user": user_to_dict(user)}


@app.post("/me/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, current_user.id)

    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
        raise HTTPException(status_code=400, detail="Unsupported file type")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large")

    file_name = f"{uuid.uuid4().hex}{ext}"
    file_path = Path(settings.UPLOAD_DIR) / "avatars" / file_name
    file_path.write_bytes(content)

    user.avatar_url = avatar_public_url(file_name)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user)
    return {"token": token, "user": user_to_dict(user)}


@app.get("/users/search")
async def search_users(
    query: str = Query(..., min_length=1),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = query.strip()
    if not q:
        return []

    users = (
        await db.scalars(
            select(User)
            .where(
                User.id != current_user.id,
                or_(
                    User.email.ilike(f"%{q}%"),
                    User.display_name.ilike(f"%{q}%"),
                ),
            )
            .order_by(User.display_name.asc())
            .limit(20)
        )
    ).all()

    return [user_to_dict(user) for user in users]


@app.get("/users/presence")
async def get_users_presence(
    userIds: list[str] = Query(default=[]),
    current_user: User = Depends(get_current_user),
):
    ids = list(dict.fromkeys([
        user_id for user_id in userIds
        if user_id and user_id != current_user.id
    ]))

    if not ids or not redis_bus.redis:
        return {"onlineUserIds": []}

    pipe = redis_bus.redis.pipeline()
    for user_id in ids:
        pipe.exists(f"presence:{user_id}")

    results = await pipe.execute()
    online_user_ids = [user_id for user_id, exists in zip(ids, results) if exists]
    return {"onlineUserIds": online_user_ids}


@app.get("/conversations")
async def list_conversations(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Conversation)
        .join(ConversationParticipant)
        .where(ConversationParticipant.user_id == current_user.id)
        .options(
            selectinload(Conversation.participants).selectinload(ConversationParticipant.user)
        )
        .order_by(Conversation.updated_at.desc())
    )

    conversations = result.scalars().unique().all()
    return [await conversation_to_dict(db, c) for c in conversations]


@app.post("/conversations")
async def create_conversation(
    data: ConversationCreateIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conversation_type = ConversationType.GROUP if data.type == "GROUP" else ConversationType.DIRECT
    unique_ids = list(dict.fromkeys([current_user.id, *data.participantIds]))

    if conversation_type == ConversationType.DIRECT and len(unique_ids) != 2:
        raise HTTPException(status_code=400, detail="DIRECT conversation must have exactly 2 users")

    if conversation_type == ConversationType.GROUP and len(unique_ids) < 2:
        raise HTTPException(status_code=400, detail="GROUP conversation must have at least 2 users")

    users = (await db.scalars(select(User).where(User.id.in_(unique_ids)))).all()
    if len(users) != len(unique_ids):
        raise HTTPException(status_code=400, detail="Some participantIds are invalid")

    direct_key = ":".join(sorted(unique_ids)) if conversation_type == ConversationType.DIRECT else None

    if direct_key:
        existing = await db.scalar(
            select(Conversation)
            .where(Conversation.direct_key == direct_key)
            .options(
                selectinload(Conversation.participants).selectinload(ConversationParticipant.user)
            )
        )
        if existing:
            return await conversation_to_dict(db, existing)

    conversation = Conversation(
        type=conversation_type,
        title=data.title.strip() if data.title and conversation_type == ConversationType.GROUP else None,
        direct_key=direct_key,
    )
    db.add(conversation)

    try:
        await db.flush()

        for user_id in unique_ids:
            role = (
                ParticipantRole.OWNER
                if conversation_type == ConversationType.GROUP and user_id == current_user.id
                else ParticipantRole.MEMBER
            )
            db.add(ConversationParticipant(
                conversation_id=conversation.id,
                user_id=user_id,
                role=role,
            ))

        await db.commit()
    except IntegrityError:
        await db.rollback()

        if direct_key:
            existing = await db.scalar(
                select(Conversation)
                .where(Conversation.direct_key == direct_key)
                .options(
                    selectinload(Conversation.participants).selectinload(ConversationParticipant.user)
                )
            )
            if existing:
                return await conversation_to_dict(db, existing)

        raise HTTPException(status_code=500, detail="Could not create conversation")

    conversation = await load_conversation(db, conversation.id)
    payload = await conversation_to_dict(db, conversation)

    await redis_bus.publish({
        "event": "conversation:new",
        "targetUserIds": unique_ids,
        "data": payload,
    })

    return payload


@app.get("/conversations/{conversation_id}/messages")
async def list_messages(
    conversation_id: str,
    limit: int = Query(50, le=100),
    before: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    membership = await ensure_participant(db, current_user.id, conversation_id)
    if not membership:
        raise HTTPException(status_code=403, detail="Forbidden")

    stmt = (
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .options(
            selectinload(Message.sender),
            selectinload(Message.reply_to).selectinload(Message.sender),
        )
    )

    if before:
        try:
            before_dt = parse_iso_datetime(before)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid before timestamp")
        stmt = stmt.where(Message.created_at < before_dt)

    stmt = stmt.order_by(Message.created_at.desc()).limit(limit)
    messages = (await db.scalars(stmt)).all()

    return [message_to_dict(m) for m in reversed(messages)]


@app.post("/conversations/{conversation_id}/read")
async def mark_read(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    membership = await ensure_participant(db, current_user.id, conversation_id)
    if not membership:
        raise HTTPException(status_code=403, detail="Forbidden")

    read_at = utcnow()
    membership.last_read_at = read_at
    await db.commit()

    payload = {
        "conversationId": conversation_id,
        "userId": current_user.id,
        "readAt": to_iso(read_at),
    }

    await redis_bus.publish({
        "event": "conversation:read",
        "conversationId": conversation_id,
        "data": payload,
    })

    return {"ok": True, **payload}


@app.post("/conversations/{conversation_id}/members")
async def add_group_members(
    conversation_id: str,
    data: GroupMembersAddIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    actor = await ensure_participant(db, current_user.id, conversation_id)
    if not actor:
        raise HTTPException(status_code=403, detail="Forbidden")

    conversation = await load_conversation(db, conversation_id)
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if conversation.type != ConversationType.GROUP:
        raise HTTPException(status_code=400, detail="Members can only be added to group chats")

    if not is_group_manager(actor):
        raise HTTPException(status_code=403, detail="Only owners/admins can add members")

    requested_ids = list(dict.fromkeys([
        user_id for user_id in data.userIds if user_id and user_id != current_user.id
    ]))

    if not requested_ids:
        raise HTTPException(status_code=400, detail="userIds are required")

    existing_member_ids = {p.user_id for p in conversation.participants}
    new_user_ids = [uid for uid in requested_ids if uid not in existing_member_ids]

    if not new_user_ids:
        return await conversation_to_dict(db, conversation)

    users = (await db.scalars(select(User).where(User.id.in_(new_user_ids)))).all()
    if len(users) != len(new_user_ids):
        raise HTTPException(status_code=400, detail="Some userIds are invalid")

    old_member_ids = list(existing_member_ids)

    for user_id in new_user_ids:
        db.add(ConversationParticipant(
            conversation_id=conversation_id,
            user_id=user_id,
            role=ParticipantRole.MEMBER,
        ))

    conversation.updated_at = utcnow()
    await db.commit()

    conversation = await load_conversation(db, conversation_id)
    payload = await conversation_to_dict(db, conversation)

    await redis_bus.publish({
        "event": "conversation:new",
        "targetUserIds": new_user_ids,
        "data": payload,
    })

    await redis_bus.publish({
        "event": "conversation:updated",
        "targetUserIds": old_member_ids,
        "data": payload,
    })

    return payload


@app.delete("/conversations/{conversation_id}/members/{user_id}")
async def remove_group_member(
    conversation_id: str,
    user_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    actor = await ensure_participant(db, current_user.id, conversation_id)
    if not actor:
        raise HTTPException(status_code=403, detail="Forbidden")

    conversation = await load_conversation(db, conversation_id)
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if conversation.type != ConversationType.GROUP:
        raise HTTPException(status_code=400, detail="Members can only be removed from group chats")

    target = await ensure_participant(db, user_id, conversation_id)
    if not target:
        raise HTTPException(status_code=404, detail="User is not a member of this group")

    if not can_remove_target(actor, target):
        raise HTTPException(status_code=403, detail="You do not have permission to remove this member")

    if target.role == ParticipantRole.OWNER:
        owner_count = await count_group_owners(db, conversation_id)
        member_count = await count_group_members(db, conversation_id)
        if owner_count == 1 and member_count > 1:
            raise HTTPException(status_code=400, detail="Promote another owner before removing the last owner")

    current_member_ids = [p.user_id for p in conversation.participants]
    await db.delete(target)

    if len(current_member_ids) == 1:
        await db.delete(conversation)
        await db.commit()

        await redis_bus.publish({
            "event": "conversation:removed",
            "targetUserIds": [user_id],
            "conversationId": conversation_id,
            "data": {"conversationId": conversation_id},
        })

        return {"ok": True, "conversationId": conversation_id, "removedUserId": user_id, "deletedConversation": True}

    conversation.updated_at = utcnow()
    await db.commit()

    updated_conversation = await load_conversation(db, conversation_id)
    remaining_member_ids = [p.user_id for p in updated_conversation.participants]
    payload = await conversation_to_dict(db, updated_conversation)

    await redis_bus.publish({
        "event": "conversation:removed",
        "targetUserIds": [user_id],
        "conversationId": conversation_id,
        "data": {"conversationId": conversation_id},
    })

    await redis_bus.publish({
        "event": "conversation:updated",
        "targetUserIds": remaining_member_ids,
        "data": payload,
    })

    return {"ok": True, "conversationId": conversation_id, "removedUserId": user_id, "deletedConversation": False}


@app.patch("/conversations/{conversation_id}/members/{user_id}/role")
async def update_group_member_role(
    conversation_id: str,
    user_id: str,
    data: GroupMemberRoleUpdateIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    actor = await ensure_participant(db, current_user.id, conversation_id)
    if not actor:
        raise HTTPException(status_code=403, detail="Forbidden")

    conversation = await load_conversation(db, conversation_id)
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if conversation.type != ConversationType.GROUP:
        raise HTTPException(status_code=400, detail="Roles are only supported for group chats")

    if not is_group_owner(actor):
        raise HTTPException(status_code=403, detail="Only owners can change roles")

    target = await ensure_participant(db, user_id, conversation_id)
    if not target:
        raise HTTPException(status_code=404, detail="User is not a member of this group")

    new_role = ParticipantRole(data.role)

    if target.user_id == current_user.id and target.role == ParticipantRole.OWNER and new_role != ParticipantRole.OWNER:
        owner_count = await count_group_owners(db, conversation_id)
        member_count = await count_group_members(db, conversation_id)
        if owner_count == 1 and member_count > 1:
            raise HTTPException(status_code=400, detail="Promote another owner before removing your last owner role")

    target.role = new_role
    conversation.updated_at = utcnow()
    await db.commit()

    updated = await load_conversation(db, conversation_id)
    payload = await conversation_to_dict(db, updated)
    target_user_ids = [p.user_id for p in updated.participants]

    await redis_bus.publish({
        "event": "conversation:updated",
        "targetUserIds": target_user_ids,
        "data": payload,
    })

    return payload


@app.get("/conversations/{conversation_id}/invites")
async def list_group_invites(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    actor = await ensure_participant(db, current_user.id, conversation_id)
    if not actor:
        raise HTTPException(status_code=403, detail="Forbidden")
    if not is_group_manager(actor):
        raise HTTPException(status_code=403, detail="Only owners/admins can manage invites")

    conversation = await load_conversation(db, conversation_id)
    if not conversation or conversation.type != ConversationType.GROUP:
        raise HTTPException(status_code=400, detail="Invites are only supported for group chats")

    invites = (await db.scalars(
        select(GroupInvite)
        .where(
            GroupInvite.conversation_id == conversation_id,
            GroupInvite.revoked_at.is_(None),
            or_(GroupInvite.expires_at.is_(None), GroupInvite.expires_at > utcnow()),
        )
        .order_by(GroupInvite.created_at.desc())
    )).all()

    return [invite_to_dict(invite) for invite in invites]


@app.post("/conversations/{conversation_id}/invites")
async def create_group_invite(
    conversation_id: str,
    data: CreateInviteIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    actor = await ensure_participant(db, current_user.id, conversation_id)
    if not actor:
        raise HTTPException(status_code=403, detail="Forbidden")
    if not is_group_manager(actor):
        raise HTTPException(status_code=403, detail="Only owners/admins can manage invites")

    conversation = await load_conversation(db, conversation_id)
    if not conversation or conversation.type != ConversationType.GROUP:
        raise HTTPException(status_code=400, detail="Invite links are only supported for group chats")

    expires_at = utcnow() + timedelta(hours=data.expiresInHours)

    for _ in range(5):
        invite = GroupInvite(
            conversation_id=conversation_id,
            token=secrets.token_urlsafe(24),
            created_by_user_id=current_user.id,
            expires_at=expires_at,
        )
        db.add(invite)

        try:
            await db.commit()
            await db.refresh(invite)
            return invite_to_dict(invite)
        except IntegrityError:
            await db.rollback()

    raise HTTPException(status_code=500, detail="Could not create invite link")


@app.post("/invites/{invite_id}/revoke")
async def revoke_group_invite(
    invite_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    invite = await db.get(GroupInvite, invite_id)
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")

    actor = await ensure_participant(db, current_user.id, invite.conversation_id)
    if not actor:
        raise HTTPException(status_code=403, detail="Forbidden")
    if not is_group_manager(actor):
        raise HTTPException(status_code=403, detail="Only owners/admins can manage invites")

    if invite.revoked_at:
        return invite_to_dict(invite)

    invite.revoked_at = utcnow()
    await db.commit()
    await db.refresh(invite)
    return invite_to_dict(invite)


@app.get("/invites/{token}")
async def preview_invite(token: str, db: AsyncSession = Depends(get_db)):
    invite = await get_active_invite(db, token)
    conversation = await load_conversation(db, invite.conversation_id)

    if not conversation or conversation.type != ConversationType.GROUP:
        raise HTTPException(status_code=400, detail="Invite is not for a group")

    return {
        "invite": invite_to_dict(invite),
        "conversation": {
            "id": conversation.id,
            "title": conversation.title or "Untitled Group",
            "type": conversation.type.value,
            "participantCount": len(conversation.participants),
        },
    }


@app.post("/invites/{token}/join")
async def join_invite(
    token: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    invite = await get_active_invite(db, token)
    conversation = await load_conversation(db, invite.conversation_id)

    if not conversation or conversation.type != ConversationType.GROUP:
        raise HTTPException(status_code=400, detail="Invite is not for a group")

    existing_membership = await ensure_participant(db, current_user.id, conversation.id)
    if existing_membership:
        payload = await conversation_to_dict(db, conversation)
        return {"ok": True, "alreadyMember": True, "conversation": payload}

    db.add(ConversationParticipant(
        conversation_id=conversation.id,
        user_id=current_user.id,
        role=ParticipantRole.MEMBER,
    ))

    invite.use_count = (invite.use_count or 0) + 1
    conversation.updated_at = utcnow()

    await db.commit()

    conversation = await load_conversation(db, conversation.id)
    payload = await conversation_to_dict(db, conversation)
    participant_ids = [p.user_id for p in conversation.participants]

    await redis_bus.publish({
        "event": "conversation:new",
        "targetUserIds": [current_user.id],
        "data": payload,
    })

    other_member_ids = [uid for uid in participant_ids if uid != current_user.id]
    if other_member_ids:
        await redis_bus.publish({
            "event": "conversation:updated",
            "targetUserIds": other_member_ids,
            "data": payload,
        })

    return {"ok": True, "alreadyMember": False, "conversation": payload}


@app.patch("/messages/{message_id}")
async def edit_message(
    message_id: str,
    data: MessageEditIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message = await load_message(db, message_id)
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    membership = await ensure_participant(db, current_user.id, message.conversation_id)
    if not membership:
        raise HTTPException(status_code=403, detail="Forbidden")

    if message.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages")
    if message.deleted_for_everyone:
        raise HTTPException(status_code=400, detail="Deleted messages cannot be edited")

    body = data.body.strip()
    if not body:
        raise HTTPException(status_code=400, detail="Message body is required")

    message.body = body[:2000]
    message.edited_at = utcnow()

    conversation = await db.get(Conversation, message.conversation_id)
    if conversation:
        conversation.updated_at = utcnow()

    await db.commit()

    updated = await load_message(db, message_id)
    payload = message_to_dict(updated)

    await redis_bus.publish({
        "event": "message:updated",
        "conversationId": updated.conversation_id,
        "data": payload,
    })

    return payload


@app.delete("/messages/{message_id}")
async def delete_message_for_everyone(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    message = await load_message(db, message_id)
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    membership = await ensure_participant(db, current_user.id, message.conversation_id)
    if not membership:
        raise HTTPException(status_code=403, detail="Forbidden")

    conversation = await db.get(Conversation, message.conversation_id)
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    can_delete = (
        message.sender_id == current_user.id or
        (conversation.type == ConversationType.GROUP and membership.role in {ParticipantRole.OWNER, ParticipantRole.ADMIN})
    )
    if not can_delete:
        raise HTTPException(status_code=403, detail="You cannot delete this message")

    if message.deleted_for_everyone:
        return {"ok": True, "message": message_to_dict(message)}

    message.body = ""
    message.deleted_for_everyone = True
    message.deleted_at = utcnow()
    conversation.updated_at = utcnow()

    await db.commit()

    updated = await load_message(db, message_id)
    payload = message_to_dict(updated)

    await redis_bus.publish({
        "event": "message:updated",
        "conversationId": updated.conversation_id,
        "data": payload,
    })

    return {"ok": True, "message": payload}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = Query(...)):
    async with SessionLocal() as db:
        try:
            user = await get_user_from_token(token, db)
        except HTTPException:
            await websocket.close(code=4401)
            return

        await manager.connect(user.id, websocket)

        try:
            conversation_ids = (
                await db.scalars(
                    select(ConversationParticipant.conversation_id)
                    .where(ConversationParticipant.user_id == user.id)
                )
            ).all()

            for cid in conversation_ids:
                await manager.join_conversation(cid, websocket)

            became_online = await redis_bus.user_connected(user.id)
            if became_online:
                peer_ids = await get_peer_user_ids(db, user.id)
                if peer_ids:
                    await redis_bus.publish({
                        "event": "user:online",
                        "targetUserIds": peer_ids,
                        "data": {"userId": user.id},
                    })

            await websocket.send_json({
                "event": "connected",
                "data": {"userId": user.id},
            })

            while True:
                packet = await websocket.receive_json()
                event = packet.get("event")
                data = packet.get("data", {})

                if event == "conversation:join":
                    conversation_id = data.get("conversationId")
                    if not conversation_id:
                        await websocket.send_json({"event": "error", "data": {"message": "conversationId is required"}})
                        continue

                    membership = await ensure_participant(db, user.id, conversation_id)
                    if not membership:
                        await websocket.send_json({"event": "error", "data": {"message": "Forbidden"}})
                        continue

                    await manager.join_conversation(conversation_id, websocket)
                    await websocket.send_json({
                        "event": "conversation:join:ack",
                        "data": {"ok": True, "conversationId": conversation_id},
                    })

                elif event == "message:send":
                    conversation_id = data.get("conversationId")
                    body = (data.get("body") or "").strip()
                    client_message_id = data.get("clientMessageId")
                    reply_to_message_id = data.get("replyToMessageId")

                    if not conversation_id or not body:
                        await websocket.send_json({
                            "event": "error",
                            "data": {"message": "conversationId and body are required"},
                        })
                        continue

                    membership = await ensure_participant(db, user.id, conversation_id)
                    if not membership:
                        await websocket.send_json({"event": "error", "data": {"message": "Forbidden"}})
                        continue

                    if reply_to_message_id:
                        reply_message = await db.scalar(
                            select(Message).where(
                                Message.id == reply_to_message_id,
                                Message.conversation_id == conversation_id,
                            )
                        )
                        if not reply_message:
                            await websocket.send_json({"event": "error", "data": {"message": "Invalid reply target"}})
                            continue

                    await manager.join_conversation(conversation_id, websocket)

                    message = None

                    if client_message_id:
                        message = await db.scalar(
                            select(Message)
                            .where(
                                Message.sender_id == user.id,
                                Message.client_message_id == client_message_id,
                            )
                            .options(
                                selectinload(Message.sender),
                                selectinload(Message.reply_to).selectinload(Message.sender),
                            )
                        )

                    if not message:
                        pending_message = Message(
                            conversation_id=conversation_id,
                            sender_id=user.id,
                            body=body[:2000],
                            client_message_id=client_message_id,
                            reply_to_message_id=reply_to_message_id,
                        )
                        db.add(pending_message)

                        conversation = await db.get(Conversation, conversation_id)
                        if conversation:
                            conversation.updated_at = utcnow()

                        try:
                            await db.commit()
                        except IntegrityError:
                            await db.rollback()

                        if client_message_id:
                            message = await db.scalar(
                                select(Message)
                                .where(
                                    Message.sender_id == user.id,
                                    Message.client_message_id == client_message_id,
                                )
                                .options(
                                    selectinload(Message.sender),
                                    selectinload(Message.reply_to).selectinload(Message.sender),
                                )
                            )

                    if not message:
                        await websocket.send_json({"event": "error", "data": {"message": "Could not send message"}})
                        continue

                    payload = message_to_dict(message)

                    await redis_bus.publish({
                        "event": "message:new",
                        "conversationId": conversation_id,
                        "data": payload,
                    })

                    await websocket.send_json({
                        "event": "message:ack",
                        "data": {
                            "clientMessageId": client_message_id,
                            "messageId": message.id,
                        },
                    })

                elif event == "typing:start":
                    conversation_id = data.get("conversationId")
                    if not conversation_id:
                        continue

                    membership = await ensure_participant(db, user.id, conversation_id)
                    if not membership:
                        continue

                    await redis_bus.publish({
                        "event": "typing:start",
                        "conversationId": conversation_id,
                        "excludeUserId": user.id,
                        "data": {"conversationId": conversation_id, "userId": user.id},
                    })

                elif event == "typing:stop":
                    conversation_id = data.get("conversationId")
                    if not conversation_id:
                        continue

                    membership = await ensure_participant(db, user.id, conversation_id)
                    if not membership:
                        continue

                    await redis_bus.publish({
                        "event": "typing:stop",
                        "conversationId": conversation_id,
                        "excludeUserId": user.id,
                        "data": {"conversationId": conversation_id, "userId": user.id},
                    })

                elif event == "conversation:read":
                    conversation_id = data.get("conversationId")
                    if not conversation_id:
                        await websocket.send_json({"event": "error", "data": {"message": "conversationId is required"}})
                        continue

                    membership = await ensure_participant(db, user.id, conversation_id)
                    if not membership:
                        await websocket.send_json({"event": "error", "data": {"message": "Forbidden"}})
                        continue

                    read_at = utcnow()
                    membership.last_read_at = read_at
                    await db.commit()

                    await redis_bus.publish({
                        "event": "conversation:read",
                        "conversationId": conversation_id,
                        "data": {
                            "conversationId": conversation_id,
                            "userId": user.id,
                            "readAt": to_iso(read_at),
                        },
                    })

                else:
                    await websocket.send_json({
                        "event": "error",
                        "data": {"message": f"Unknown event: {event}"},
                    })

        except WebSocketDisconnect:
            pass
        finally:
            await manager.disconnect(user.id, websocket)

            became_offline = await redis_bus.user_disconnected(user.id)
            if became_offline:
                async with SessionLocal() as db2:
                    peer_ids = await get_peer_user_ids(db2, user.id)
                    if peer_ids:
                        await redis_bus.publish({
                            "event": "user:offline",
                            "targetUserIds": peer_ids,
                            "data": {"userId": user.id},
                        })