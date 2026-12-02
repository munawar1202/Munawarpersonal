"""What the phone may send for each synced table. Anything not listed here is ignored."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, HttpUrl, StringConstraints

Cents = Annotated[int, Field(ge=0, le=100_000_000)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=200)]
Label = Annotated[str, StringConstraints(max_length=100)]


class SyncedIn(BaseModel):
    # The phone echoes back rows it pulled, server-only fields included; those are dropped here.
    model_config = ConfigDict(extra="ignore")

    id: UUID
    created_at: AwareDatetime
    updated_at: AwareDatetime
    deleted_at: AwareDatetime | None = None


class ShiftIn(SyncedIn):
    clock_in_at: AwareDatetime
    clock_out_at: AwareDatetime | None = None
    notes: str = ""
    edited: bool = False


class CustomerIn(SyncedIn):
    name: Name
    phone: Annotated[str, StringConstraints(max_length=50)] = ""
    email: Annotated[str, StringConstraints(max_length=320)] = ""


class CharterIn(SyncedIn):
    customer_id: UUID | None = None
    scheduled_start: AwareDatetime | None = None
    scheduled_end: AwareDatetime | None = None
    actual_start: AwareDatetime | None = None
    actual_end: AwareDatetime | None = None
    trip_type: Label = ""
    party_size: Annotated[int, Field(ge=1, le=500)] | None = None
    price_cents: Cents | None = None
    status: Literal["scheduled", "in_progress", "completed", "cancelled"]
    source: Annotated[str, StringConstraints(max_length=50)] = "manual"
    external_id: Annotated[str, StringConstraints(max_length=200)] | None = None
    external_payload: dict[str, Any] | None = None
    notes: str = ""
    locked_at: AwareDatetime | None = None


class PaymentIn(SyncedIn):
    charter_id: UUID
    kind: Literal["deposit", "balance", "tip"]
    amount_cents: Cents
    method: Label
    received_at: AwareDatetime


class EngineReadingIn(SyncedIn):
    charter_id: UUID
    engine: Literal["single", "port", "starboard"]
    phase: Literal["start", "end"]
    hours: Annotated[Decimal, Field(ge=0, le=999_999, decimal_places=1)]
    photo_id: UUID | None = None


class ExpenseIn(SyncedIn):
    charter_id: UUID | None = None
    category: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    amount_cents: Cents
    vendor: Annotated[str, StringConstraints(max_length=200)] = ""
    payment_method: Label = ""
    spent_at: AwareDatetime
    notes: str = ""
    photo_id: UUID | None = None


class SignoffIn(SyncedIn):
    charter_id: UUID
    kind: Literal["waiver", "completion"]
    signer_name: Name
    signature_photo_id: UUID | None = None
    rating: Annotated[int, Field(ge=1, le=5)] | None = None
    comment: str = ""
    waiver_accepted: bool | None = None
    waiver_version: int | None = None
    signed_at: AwareDatetime


class MediaIn(SyncedIn):
    kind: Annotated[str, StringConstraints(min_length=1, max_length=30)]
    content_type: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    size_bytes: Annotated[int, Field(ge=1)]
    sha256: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]


class PushIn(BaseModel):
    changes: dict[str, list[dict[str, Any]]]


class PairIn(BaseModel):
    code: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    device_name: Annotated[str, StringConstraints(min_length=1, max_length=100)]


class LoginIn(BaseModel):
    email: Annotated[str, StringConstraints(min_length=3, max_length=320)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=1000)]
    totp: Annotated[str, StringConstraints(min_length=6, max_length=6, pattern=r"^\d{6}$")] | None = None


OptionList = Annotated[
    list[Annotated[str, StringConstraints(min_length=1, max_length=100)]], Field(min_length=1, max_length=50)
]


class AppSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    engines: Literal[1, 2]
    trip_types: OptionList
    expense_categories: OptionList
    payment_methods: OptionList
    waiver_enabled: bool
    waiver_text: str
    # Managed by the server: goes up by one whenever the waiver text changes.
    waiver_version: int = 0
    google_review_url: HttpUrl | Literal[""]
    time_zone: Annotated[str, StringConstraints(min_length=1, max_length=64)]


class DeviceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    paired_at: datetime
    last_seen_at: datetime | None
    revoked_at: datetime | None
