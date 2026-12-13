"""What the phone may send for each synced table. Anything not listed here is ignored."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, HttpUrl, StringConstraints, model_validator

from .storage import max_bytes

Cents = Annotated[int, Field(ge=0, le=100_000_000)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=200)]
Label = Annotated[str, StringConstraints(max_length=100)]


def _blank_if_missing(value: Any) -> Any:
    return "" if value is None else value


# Text a phone may send as empty (null) rather than blank, for fields added after its first build.
OptionalText = Annotated[str, BeforeValidator(_blank_if_missing)]
OptionalLabel = Annotated[str, BeforeValidator(_blank_if_missing), StringConstraints(max_length=100)]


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
    booking_ref: Annotated[str, BeforeValidator(_blank_if_missing), StringConstraints(max_length=100)] = ""
    cancel_reason: OptionalLabel = ""
    cancel_note: OptionalText = ""
    cancelled_at: AwareDatetime | None = None
    photo_consent: bool | None = None
    photo_consent_version: int | None = None


class PaymentIn(SyncedIn):
    charter_id: UUID
    kind: Literal["deposit", "balance", "tip", "refund"]
    amount_cents: Cents
    method: Label
    received_at: AwareDatetime
    note: OptionalText = ""
    photo_id: UUID | None = None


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
    paid_by: Literal["company", "shared", "captain"] = "company"
    needs_approval: bool = False
    estimate_photo_id: UUID | None = None
    work_day_id: UUID | None = None


Latitude = Annotated[float, Field(ge=-90, le=90)]
Longitude = Annotated[float, Field(ge=-180, le=180)]


class WorkDayIn(SyncedIn):
    day: date
    kind: Literal["project", "maintenance", "off"]
    started_at: AwareDatetime | None = None
    ended_at: AwareDatetime | None = None
    site: Label = ""
    start_lat: Latitude | None = None
    start_lng: Longitude | None = None
    end_lat: Latitude | None = None
    end_lng: Longitude | None = None
    notes: OptionalText = ""
    hours: float | None = Field(default=None, ge=0, le=24)


class CharterEventIn(SyncedIn):
    charter_id: UUID
    kind: Literal["cancelled", "rescheduled", "restored"]
    reason: OptionalLabel = ""
    note: OptionalText = ""
    from_start: AwareDatetime | None = None
    to_start: AwareDatetime | None = None
    at: AwareDatetime
    by: Literal["phone", "back_office", "wix"]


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
    charter_id: UUID | None = None
    content_type: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    size_bytes: Annotated[int, Field(ge=1)]
    sha256: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]

    @model_validator(mode="after")
    def _not_too_big(self) -> "MediaIn":
        if self.size_bytes > max_bytes(self.content_type):
            raise ValueError(f"file is larger than the {max_bytes(self.content_type) // (1024 * 1024)} MB limit")
        return self


Platform = Literal["instagram", "facebook", "tiktok"]
# What may be attached to a task: what phones save to Photos and the social apps accept, plus everyday documents.
TASK_FILE_TYPES = (
    "image/jpeg", "image/png", "image/heic", "video/mp4", "video/quicktime",
    "application/pdf",
    "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
)
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
TypeName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Caption = Annotated[str, BeforeValidator(_blank_if_missing), StringConstraints(max_length=5000)]
TaskText = Annotated[str, BeforeValidator(_blank_if_missing), StringConstraints(max_length=5000)]


class TaskTypeIn(SyncedIn):
    name: TypeName


class TaskIn(SyncedIn):
    """A task Cody makes for himself. The sync rules refuse it for a task made in the back office."""

    origin: Literal["phone"]
    title: Title
    type_id: UUID
    note: TaskText = ""
    caption: Caption = ""
    platforms: Annotated[list[Platform], BeforeValidator(lambda value: value or []), Field(max_length=3)] = []
    post_by: date | None = None
    sent_at: AwareDatetime


class TaskFileIn(SyncedIn):
    post_id: UUID
    position: Annotated[int, Field(ge=0)] = 0
    # The uploaded file itself: it travels to storage the way receipts and trip photos do.
    media_id: UUID
    file_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    content_type: Literal[TASK_FILE_TYPES]
    size_bytes: Annotated[int, Field(ge=1)]


class TaskUpdateIn(SyncedIn):
    post_id: UUID
    status: Literal["posted", "cant_post", "waiting"]
    link: Annotated[str, BeforeValidator(_blank_if_missing), StringConstraints(max_length=500)] = ""
    note: OptionalText = ""
    at: AwareDatetime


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


OptionalList = Annotated[list[Annotated[str, StringConstraints(min_length=1, max_length=100)]], Field(max_length=50)]
ClockTime = Annotated[str, StringConstraints(pattern=r"^$|^([01][0-9]|2[0-3]):[0-5][0-9]$")]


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

    # Rules for days and expenses. Each has a default that means "no rule", so settings saved
    # before these existed stay valid and nothing is enforced until the owner sets it.
    project_sites: OptionalList = ["Office"]
    # Latest arrival, as "HH:MM", for a project day to count in full. Empty = no deadline.
    project_day_latest_start: ClockTime = ""
    project_day_min_hours: Annotated[float, Field(ge=0, le=24)] = 0
    # Project days due in a week holding 0, 1, 2, ... charters. The last entry covers every busier week.
    project_days_by_charters: Annotated[list[Annotated[int, Field(ge=0, le=7)]], Field(max_length=8)] = []
    maintenance_days_per_month: Annotated[int, Field(ge=0, le=31)] = 0
    off_days_per_week: Annotated[int, Field(ge=0, le=7)] = 0
    # `expense_categories` above are paid in full by the business. These two are the other kinds.
    shared_expense_categories: OptionalList = []
    captain_expense_categories: OptionalList = []
    # A shared expense above this amount needs the owner's approval first. 0 = never.
    shared_expense_approval_cents: Cents = 0
    receipts_required: bool = True
    # Charters completed in a week beyond this many are counted as extra. 0 = not counted.
    busy_week_charters: Annotated[int, Field(ge=0, le=50)] = 0
    # Set aside for boat maintenance per completed charter. 0 = not tracked.
    maintenance_set_aside_cents: Cents = 0
    # The business's share of a shared repair, and the most it pays over a rolling number of months. 0 = not set.
    shared_repair_company_percent: Annotated[int, Field(ge=0, le=100)] = 0
    shared_repair_cap_cents: Cents = 0
    shared_repair_cap_months: Annotated[int, Field(ge=1, le=24)] = 6
    # Business days dock cash may wait before it shows as late. 0 = no deadline.
    cash_deposit_business_days: Annotated[int, Field(ge=0, le=30)] = 0
    # Reasons offered when a charter is cancelled or moved.
    change_reasons: OptionList = ["Customer asked", "Weather", "Boat or engine problem", "Captain unavailable", "No-show", "Other"]
    # The owner's own wording for asking customers whether trip photos may be used. Empty = not asked.
    photo_consent_text: str = ""
    # Managed by the server: goes up by one whenever the photo question changes.
    photo_consent_version: int = 0


Username = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[A-Za-z0-9._-]{3,50}$")]
PhonePassword = Annotated[str, StringConstraints(min_length=8, max_length=200)]


class PhoneUserIn(BaseModel):
    username: Username
    password: PhonePassword


class PasswordIn(BaseModel):
    password: PhonePassword


# Back office passwords are longer than phone ones: the back office is reachable from anywhere.
AdminPassword = Annotated[str, StringConstraints(min_length=12, max_length=200)]
Permission = Literal["calendar", "charters", "customers", "money", "expenses", "content", "posts"]


class PersonIn(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+$")]
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""
    password: AdminPassword
    permissions: Annotated[list[Permission], Field(max_length=10)] = []


class PersonChangeIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""
    permissions: Annotated[list[Permission], Field(max_length=10)]


class AdminPasswordIn(BaseModel):
    password: AdminPassword


class OwnPasswordIn(BaseModel):
    current_password: Annotated[str, StringConstraints(min_length=1, max_length=1000)]
    new_password: AdminPassword


class PersonOut(BaseModel):
    id: UUID
    email: str
    name: str
    role: str
    permissions: list[str]
    active: bool
    created_at: datetime
    last_signed_in_at: datetime | None


class PhoneLoginIn(BaseModel):
    # Not checked against the rules for new user IDs: a wrong one simply does not match.
    username: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=100)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    device_name: Annotated[str, StringConstraints(min_length=1, max_length=100)]


class PhoneUserOut(BaseModel):
    id: UUID
    username: str
    active: bool
    created_at: datetime
    phones: int
    last_seen_at: datetime | None


class CharterAdminIn(BaseModel):
    """A charter the owner adds or changes in the back office."""

    customer_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    customer_phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)] = ""
    scheduled_start: AwareDatetime
    trip_type: Label = ""
    party_size: Annotated[int, Field(ge=1, le=500)] | None = None
    price_cents: Cents | None = None
    booking_ref: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""
    notes: str = ""
    # Required when the start time changes.
    change_reason: Label = ""
    change_note: str = ""


Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class CancelIn(BaseModel):
    reason: Reason
    note: str = ""


class RefundIn(BaseModel):
    amount_cents: Annotated[int, Field(gt=0, le=100_000_000)]
    method: Label
    note: str = ""


class ApprovalIn(BaseModel):
    decision: Literal["approved", "declined"]


class DepositIn(BaseModel):
    deposited: bool


class DeviceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    paired_at: datetime
    last_seen_at: datetime | None
    revoked_at: datetime | None
    phone_user_id: UUID | None


class TaskTypeNewIn(BaseModel):
    name: TypeName


class TaskTypeChangeIn(TaskTypeNewIn):
    hidden: bool = False


class TaskChangeIn(BaseModel):
    title: Title
    type_id: UUID
    note: TaskText = ""
    post_by: date | None = None
    # Only kept for tasks of a social type.
    caption: Caption = ""
    platforms: Annotated[list[Platform], Field(max_length=3)] = []


class TaskNewIn(TaskChangeIn):
    # Trip photos and videos to include as they are.
    media_ids: Annotated[list[UUID], Field(max_length=20)] = []


class TaskUploadIn(BaseModel):
    file_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    content_type: Literal[TASK_FILE_TYPES]
    size_bytes: Annotated[int, Field(ge=1)]

    @model_validator(mode="after")
    def _not_too_big(self) -> "TaskUploadIn":
        if self.size_bytes > max_bytes(self.content_type):
            raise ValueError(f"file is larger than the {max_bytes(self.content_type) // (1024 * 1024)} MB limit")
        return self
