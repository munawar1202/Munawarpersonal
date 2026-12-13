import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import BigInteger, Boolean, Date, DateTime, Float, ForeignKey, Integer, Numeric, Sequence, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


# One counter shared by every synced table. Each server-side write takes the next number, so a phone
# can ask "what changed after number N?" without depending on anyone's clock.
sync_seq = Sequence("sync_seq", metadata=Base.metadata)

Timestamp = DateTime(timezone=True)


class Synced:
    """Columns every phone-synced table has. Ids and timestamps are made on the phone, offline.

    References between synced tables (charter_id, photo_id, ...) are deliberately not database
    foreign keys: records can arrive in any order after days offline, and a strict link would
    reject data the phone can never get back.
    """

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(Timestamp)
    updated_at: Mapped[datetime] = mapped_column(Timestamp)
    deleted_at: Mapped[datetime | None] = mapped_column(Timestamp)
    device_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("devices.id"))
    server_seq: Mapped[int] = mapped_column(BigInteger, index=True)


class Shift(Synced, Base):
    __tablename__ = "shifts"

    clock_in_at: Mapped[datetime] = mapped_column(Timestamp)
    clock_out_at: Mapped[datetime | None] = mapped_column(Timestamp)
    notes: Mapped[str] = mapped_column(Text, default="")
    edited: Mapped[bool] = mapped_column(Boolean, default=False)


class Customer(Synced, Base):
    __tablename__ = "customers"

    name: Mapped[str] = mapped_column(String(200))
    phone: Mapped[str] = mapped_column(String(50), default="")
    email: Mapped[str] = mapped_column(String(320), default="")


class Charter(Synced, Base):
    __tablename__ = "charters"

    customer_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    scheduled_start: Mapped[datetime | None] = mapped_column(Timestamp, index=True)
    scheduled_end: Mapped[datetime | None] = mapped_column(Timestamp)
    actual_start: Mapped[datetime | None] = mapped_column(Timestamp)
    actual_end: Mapped[datetime | None] = mapped_column(Timestamp)
    trip_type: Mapped[str] = mapped_column(String(100), default="")
    party_size: Mapped[int | None] = mapped_column(Integer)
    # What was agreed for the trip, so the phone can show what is still owed. Not revenue: that is payments.
    price_cents: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20))
    source: Mapped[str] = mapped_column(String(50), default="manual")
    external_id: Mapped[str | None] = mapped_column(String(200))
    external_payload: Mapped[dict | None] = mapped_column(JSONB)
    notes: Mapped[str] = mapped_column(Text, default="")
    locked_at: Mapped[datetime | None] = mapped_column(Timestamp)
    # The booking system's own number for this trip (for example the Wix booking number).
    booking_ref: Mapped[str] = mapped_column(String(100), default="", server_default="")
    cancel_reason: Mapped[str] = mapped_column(String(100), default="", server_default="")
    cancel_note: Mapped[str] = mapped_column(Text, default="", server_default="")
    cancelled_at: Mapped[datetime | None] = mapped_column(Timestamp)
    # The customer's answer to the owner's photo question at the start of the trip. None = not asked.
    photo_consent: Mapped[bool | None] = mapped_column(Boolean)
    photo_consent_version: Mapped[int | None] = mapped_column(Integer)


class Payment(Synced, Base):
    __tablename__ = "payments"

    charter_id: Mapped[uuid.UUID] = mapped_column(index=True)
    kind: Mapped[str] = mapped_column(String(20))
    amount_cents: Mapped[int] = mapped_column(Integer)
    method: Mapped[str] = mapped_column(String(100))
    received_at: Mapped[datetime] = mapped_column(Timestamp)
    # Set by the owner in the back office once dock cash is seen in the bank. The phone never sends it.
    deposited_at: Mapped[datetime | None] = mapped_column(Timestamp)
    # Why money changed hands (mainly for refunds), and an optional photo as proof.
    note: Mapped[str] = mapped_column(Text, default="", server_default="")
    photo_id: Mapped[uuid.UUID | None] = mapped_column()


class EngineReading(Synced, Base):
    __tablename__ = "engine_readings"

    charter_id: Mapped[uuid.UUID] = mapped_column(index=True)
    engine: Mapped[str] = mapped_column(String(20))
    phase: Mapped[str] = mapped_column(String(10))
    hours: Mapped[Decimal] = mapped_column(Numeric(8, 1))
    photo_id: Mapped[uuid.UUID | None] = mapped_column()


class Expense(Synced, Base):
    __tablename__ = "expenses"

    charter_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    category: Mapped[str] = mapped_column(String(100))
    amount_cents: Mapped[int] = mapped_column(Integer)
    vendor: Mapped[str] = mapped_column(String(200), default="")
    payment_method: Mapped[str] = mapped_column(String(100), default="")
    spent_at: Mapped[datetime] = mapped_column(Timestamp, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    photo_id: Mapped[uuid.UUID | None] = mapped_column()
    # Who bears the cost: the business, both halves of a shared repair, or the captain himself.
    paid_by: Mapped[str] = mapped_column(String(20), default="company", server_default="company")
    needs_approval: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    estimate_photo_id: Mapped[uuid.UUID | None] = mapped_column()
    work_day_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    # The owner's decision on a repair that needed approval. The phone never sends these.
    approval: Mapped[str | None] = mapped_column(String(20))
    approval_at: Mapped[datetime | None] = mapped_column(Timestamp)


class CharterEvent(Synced, Base):
    """A cancellation, reschedule or un-cancellation of a charter: who did it, when and why."""

    __tablename__ = "charter_events"

    charter_id: Mapped[uuid.UUID] = mapped_column(index=True)
    kind: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str] = mapped_column(String(100), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    from_start: Mapped[datetime | None] = mapped_column(Timestamp)
    to_start: Mapped[datetime | None] = mapped_column(Timestamp)
    at: Mapped[datetime] = mapped_column(Timestamp, index=True)
    by: Mapped[str] = mapped_column(String(20))


class WorkDay(Synced, Base):
    """A day that is not a charter: work on the owner's projects, boat upkeep, or a day off.

    `day` is the calendar date as the phone saw it. A project day also records when the captain
    arrived and left, and where the phone was at each moment.
    """

    __tablename__ = "work_days"

    day: Mapped[date] = mapped_column(Date, index=True)
    kind: Mapped[str] = mapped_column(String(20))
    started_at: Mapped[datetime | None] = mapped_column(Timestamp)
    ended_at: Mapped[datetime | None] = mapped_column(Timestamp)
    site: Mapped[str] = mapped_column(String(100), default="")
    start_lat: Mapped[float | None] = mapped_column(Float)
    start_lng: Mapped[float | None] = mapped_column(Float)
    end_lat: Mapped[float | None] = mapped_column(Float)
    end_lng: Mapped[float | None] = mapped_column(Float)
    notes: Mapped[str] = mapped_column(Text, default="")
    # Typed by the captain on a maintenance day; a project day's hours come from its start and end.
    hours: Mapped[float | None] = mapped_column(Float)


class Signoff(Synced, Base):
    __tablename__ = "signoffs"

    charter_id: Mapped[uuid.UUID] = mapped_column(index=True)
    kind: Mapped[str] = mapped_column(String(20))
    signer_name: Mapped[str] = mapped_column(String(200))
    signature_photo_id: Mapped[uuid.UUID | None] = mapped_column()
    rating: Mapped[int | None] = mapped_column(Integer)
    comment: Mapped[str] = mapped_column(Text, default="")
    waiver_accepted: Mapped[bool | None] = mapped_column(Boolean)
    waiver_version: Mapped[int | None] = mapped_column(Integer)
    signed_at: Mapped[datetime] = mapped_column(Timestamp)


class Media(Synced, Base):
    __tablename__ = "media"

    kind: Mapped[str] = mapped_column(String(30))
    # Set for photos and videos of a trip; other photos are linked from their own record instead.
    charter_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    # Set by the server only, never by the phone.
    s3_key: Mapped[str | None] = mapped_column(String(300))
    upload_status: Mapped[str] = mapped_column(String(20), default="pending")
    uploaded_at: Mapped[datetime | None] = mapped_column(Timestamp)


class TaskType(Synced, Base):
    """A kind of task (social media post, paperwork, ...). Anyone who makes tasks can add one; the owner renames or hides them."""

    __tablename__ = "task_types"

    name: Mapped[str] = mapped_column(String(60))
    # Tasks of a social type also carry a caption and where to post it.
    social: Mapped[bool] = mapped_column(Boolean, default=False)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)


class Task(Synced, Base):
    """Something for Cody to do, with text and files.

    The first tasks were only social media posts, so the tables and their sync names still say "posts":
    renaming them would cut off phones running an older build.
    """

    __tablename__ = "posts"

    title: Mapped[str] = mapped_column(String(200))
    type_id: Mapped[uuid.UUID] = mapped_column()
    # "back_office", or "phone" for Cody's own to-dos. A phone may only change the ones made on a phone.
    origin: Mapped[str] = mapped_column(String(20), default="back_office")
    caption: Mapped[str] = mapped_column(Text, default="")
    platforms: Mapped[list] = mapped_column(JSONB, default=list)
    # The day it should be done by.
    post_by: Mapped[date | None] = mapped_column(Date)
    # The task's text box.
    note: Mapped[str] = mapped_column(Text, default="")
    # Who made it: the back office login's name (or email), or the phone's user ID.
    created_by: Mapped[str] = mapped_column(String(320), default="")
    # Empty while files are still uploading; the phone shows only tasks that were sent.
    sent_at: Mapped[datetime | None] = mapped_column(Timestamp)


class TaskFile(Synced, Base):
    """One photo, video or document of a task: uploaded in the back office, or (with `media_id`) a trip
    photo reused as it is or a file the phone uploaded."""

    __tablename__ = "post_files"

    post_id: Mapped[uuid.UUID] = mapped_column(index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    media_id: Mapped[uuid.UUID | None] = mapped_column()
    file_name: Mapped[str] = mapped_column(String(200), default="")
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    s3_key: Mapped[str | None] = mapped_column(String(300))
    upload_status: Mapped[str] = mapped_column(String(20), default="pending")


class TaskUpdate(Synced, Base):
    """Cody's answer on a task, made on the phone: done ("posted"), can't do it ("cant_post"), or back to waiting."""

    __tablename__ = "post_updates"

    post_id: Mapped[uuid.UUID] = mapped_column(index=True)
    status: Mapped[str] = mapped_column(String(20))
    link: Mapped[str] = mapped_column(Text, default="")
    note: Mapped[str] = mapped_column(Text, default="")
    at: Mapped[datetime] = mapped_column(Timestamp)


class Settings(Base):
    """A single row (id 1) holding the app's configurable lists and switches."""

    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    data: Mapped[dict] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(Timestamp, server_default=func.now())
    server_seq: Mapped[int] = mapped_column(BigInteger)


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    paired_at: Mapped[datetime] = mapped_column(Timestamp, server_default=func.now())
    last_seen_at: Mapped[datetime | None] = mapped_column(Timestamp)
    revoked_at: Mapped[datetime | None] = mapped_column(Timestamp)
    # The login the phone signed in with. Empty for phones paired with a code before logins existed.
    phone_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("phone_users.id"), index=True)


class PhoneUser(Base):
    """A user ID and password the captain signs in to the phone app with. Made by the owner in the back office."""

    __tablename__ = "phone_users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True)
    password_hash: Mapped[str] = mapped_column(String(200))
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(Timestamp)
    disabled_at: Mapped[datetime | None] = mapped_column(Timestamp)
    created_at: Mapped[datetime] = mapped_column(Timestamp, server_default=func.now())


class IntegrationRun(Base):
    """One check of an outside booking system (Wix today), kept so the owner can see it is working."""

    __tablename__ = "integration_runs"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(30), index=True)
    started_at: Mapped[datetime] = mapped_column(Timestamp, index=True)
    finished_at: Mapped[datetime | None] = mapped_column(Timestamp)
    ok: Mapped[bool] = mapped_column(Boolean, default=False)
    error: Mapped[str | None] = mapped_column(Text)
    created: Mapped[int] = mapped_column(Integer, default=0)
    updated: Mapped[int] = mapped_column(Integer, default=0)
    cancelled: Mapped[int] = mapped_column(Integer, default=0)
    unchanged: Mapped[int] = mapped_column(Integer, default=0)


class PairingCode(Base):
    __tablename__ = "pairing_codes"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(Timestamp, server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(Timestamp)
    used_at: Mapped[datetime | None] = mapped_column(Timestamp)


class AdminUser(Base):
    __tablename__ = "admin_users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    password_hash: Mapped[str] = mapped_column(String(200))
    totp_secret: Mapped[str | None] = mapped_column(String(64))
    # The authenticator time-step last accepted, so a code cannot be replayed.
    last_totp_step: Mapped[int] = mapped_column(BigInteger, default=0)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(Timestamp)
    created_at: Mapped[datetime] = mapped_column(Timestamp, server_default=func.now())
    # "owner" sees and changes everything; a "member" only sees the areas listed in `permissions`.
    role: Mapped[str] = mapped_column(String(20), default="owner", server_default="owner")
    permissions: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    name: Mapped[str] = mapped_column(String(100), default="", server_default="")
    disabled_at: Mapped[datetime | None] = mapped_column(Timestamp)


class AdminSession(Base):
    __tablename__ = "admin_sessions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    admin_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("admin_users.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(Timestamp, server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(Timestamp)
