"""Made-up data so the back office has something to show. Never real customers.

Everything it creates belongs to one marker device, so it can be removed without touching real data.
"""

import hashlib
import random
import struct
import uuid
import zlib
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from . import models, security, storage
from .config import settings
from .reports import business_tz
from .sync import SYNCED

DEVICE_NAME = "Sample data (safe to remove)"


def _png(width: int, height: int, color: tuple[int, int, int], stripe: tuple[int, int, int]) -> bytes:
    """A tiny striped picture, built by hand so no image library is needed."""
    rows = b"".join(b"\x00" + bytes(stripe if (y // 12) % 2 else color) * width for y in range(height))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


_PICTURES = {
    "receipt": _png(240, 320, (250, 250, 245), (225, 225, 215)),
    "engine_meter": _png(320, 240, (30, 40, 50), (60, 80, 100)),
    "signature": _png(320, 120, (255, 255, 255), (235, 240, 250)),
    "trip_sea": _png(480, 480, (40, 120, 170), (70, 160, 200)),
    "trip_sunset": _png(480, 480, (240, 150, 80), (250, 190, 120)),
}
# Recent trips get a few trip photos, each with a different answer to the photo question.
_TRIP_PHOTO_ANSWERS = {9: True, 5: False, 2: None}


def _sample_device(db: Session) -> models.Device | None:
    return db.scalar(select(models.Device).where(models.Device.name == DEVICE_NAME))


def clear(db: Session) -> None:
    device = _sample_device(db)
    if device is None:
        return
    for key in db.scalars(select(models.Media.s3_key).where(models.Media.device_id == device.id, models.Media.s3_key.is_not(None))):
        storage.s3.delete_object(Bucket=settings.s3_bucket, Key=key)
    for model, _ in SYNCED.values():
        db.execute(delete(model).where(model.device_id == device.id))
    db.delete(device)
    db.commit()


def load(db: Session) -> None:
    if _sample_device(db) is not None:
        return
    rng = random.Random(7)
    tz = business_tz(db)
    now = datetime.now(timezone.utc)
    # Revoked from birth: this "device" exists only to label the rows, it can never sign in.
    device = models.Device(
        id=uuid.uuid4(), name=DEVICE_NAME, token_hash=security.hash_token(security.new_token("sample")), revoked_at=now
    )
    db.add(device)
    db.flush()

    def add(model, **fields):
        row = model(id=uuid.uuid4(), created_at=now, updated_at=now, device_id=device.id,
                    server_seq=models.sync_seq.next_value(), **fields)
        db.add(row)
        return row

    def photo(kind: str, picture: str | None = None, charter_id: uuid.UUID | None = None) -> uuid.UUID:
        content = _PICTURES[picture or kind]
        row = add(models.Media, kind=kind, charter_id=charter_id, content_type="image/png", size_bytes=len(content),
                  sha256=hashlib.sha256(content).hexdigest(), upload_status="uploaded", uploaded_at=now)
        row.s3_key = storage.media_key(row.id)
        storage.s3.put_object(Bucket=settings.s3_bucket, Key=row.s3_key, Body=content, ContentType="image/png")
        return row.id

    def at(days_ago: int, hour: int, minute: int = 0) -> datetime:
        day = (now.astimezone(tz) - timedelta(days=days_ago)).date()
        return datetime.combine(day, time(hour, minute), tz)

    customers = [
        add(models.Customer, name=f"Sample Customer {letter}", phone=f"555-01{n:02d}", email=f"sample{n}@example.test")
        for n, letter in enumerate("ABCDEFGH", start=1)
    ]
    sharable: list[tuple[uuid.UUID, str]] = []
    trip_prices = {"inshore": 45000, "offshore": 90000, "sunset": 30000}
    engine_hours = Decimal("1480.0")

    for days_ago in (58, 52, 47, 44, 39, 33, 30, 26, 21, 17, 12, 9, 5, 2):
        trip_type = rng.choice(list(trip_prices))
        price = trip_prices[trip_type]
        length = {"inshore": 4, "offshore": 6, "sunset": 3}[trip_type]
        start = at(days_ago, 17 if trip_type == "sunset" else rng.choice([6, 7]))
        customer = rng.choice(customers)
        used = Decimal(rng.randint(length * 6, length * 9)) / 10
        trip = add(models.Charter, customer_id=customer.id, scheduled_start=start,
                   scheduled_end=start + timedelta(hours=length), actual_start=start + timedelta(minutes=5),
                   actual_end=start + timedelta(hours=length, minutes=10), trip_type=trip_type,
                   party_size=rng.randint(2, 6), status="completed", source="manual",
                   notes="Sample charter", locked_at=start + timedelta(hours=length, minutes=10))
        add(models.Shift, clock_in_at=start - timedelta(minutes=45), clock_out_at=start + timedelta(hours=length, minutes=40),
            notes="", edited=days_ago == 26)
        add(models.Payment, charter_id=trip.id, kind="deposit", amount_cents=price // 4,
            method="paid online via Wix", received_at=start - timedelta(days=6))
        add(models.Payment, charter_id=trip.id, kind="balance", amount_cents=price - price // 4,
            method=rng.choice(["cash", "card", "Venmo", "Zelle"]), received_at=start)
        if rng.random() < 0.8:
            add(models.Payment, charter_id=trip.id, kind="tip", amount_cents=rng.choice([2000, 4000, 5000, 10000]),
                method=rng.choice(["cash", "Venmo"]), received_at=trip.actual_end)
        add(models.EngineReading, charter_id=trip.id, engine="single", phase="start", hours=engine_hours, photo_id=photo("engine_meter"))
        engine_hours += used
        add(models.EngineReading, charter_id=trip.id, engine="single", phase="end", hours=engine_hours, photo_id=photo("engine_meter"))
        add(models.Expense, charter_id=trip.id, category="fuel", amount_cents=rng.randint(6000, 22000),
            vendor="Sample Marina Fuel Dock", payment_method="card", spent_at=start - timedelta(minutes=30),
            notes="", photo_id=photo("receipt"))
        for category, low, high in (("bait", 2500, 6000), ("ice", 800, 2000)):
            if rng.random() < 0.7:
                add(models.Expense, charter_id=trip.id, category=category, amount_cents=rng.randint(low, high),
                    vendor="Sample Bait & Tackle", payment_method="cash", spent_at=start - timedelta(minutes=50), notes="")
        if days_ago in _TRIP_PHOTO_ANSWERS:
            trip.photo_consent = _TRIP_PHOTO_ANSWERS[days_ago]
            for picture in ("trip_sea", "trip_sunset", "trip_sea"):
                media_id = photo("trip_photo", picture, trip.id)
                if trip.photo_consent:
                    sharable.append((media_id, picture))
        add(models.Signoff, charter_id=trip.id, kind="completion", signer_name=customer.name,
            signature_photo_id=photo("signature"), rating=rng.choice([5, 5, 5, 4, 4, 3]),
            comment=rng.choice(["Great day on the water.", "Caught our limit!", "Kids loved it.", ""]),
            signed_at=trip.actual_end)

    upcoming = at(-3, 7)
    add(models.Charter, customer_id=customers[0].id, scheduled_start=upcoming, scheduled_end=upcoming + timedelta(hours=4),
        trip_type="inshore", party_size=4, status="scheduled", source="manual", notes="Sample upcoming charter")
    for days_ago, category, cents, vendor in ((40, "maintenance", 38500, "Sample Marine Service"),
                                              (23, "dock fees", 25000, "Sample Marina"),
                                              (8, "tackle", 12950, "Sample Bait & Tackle")):
        add(models.Expense, charter_id=None, category=category, amount_cents=cents, vendor=vendor,
            payment_method="card", spent_at=at(days_ago, 11), notes="General business expense (sample)",
            photo_id=photo("receipt"))
    types = {t.name: t.id for t in db.scalars(select(models.TaskType).where(models.TaskType.hidden.is_(False)))}
    social = db.scalar(select(models.TaskType.id).where(models.TaskType.social).limit(1))
    add(models.Task, title="Sample: send in the dock lease", type_id=types.get("Paperwork", social), origin="back_office",
        note="Sample task. Sign it and bring it to the office.", platforms=[], post_by=at(-4, 12).date(),
        created_by="Sample owner", sent_at=at(2, 10))
    add(models.Task, title="Sample: change the fuel filter", type_id=types.get("Boat maintenance", social), origin="phone",
        note="Sample task Cody made himself.", platforms=[], created_by="sample-captain", sent_at=at(1, 10))
    for days_ago, caption, platforms, answer in (
        (6, "Sample post: what a day on the water!", ["instagram", "facebook"], "posted"),
        (1, "Sample post: sunset run, book your trip", ["instagram", "tiktok"], None),
    ):
        task = add(models.Task, title="Sample: share a day on the water", type_id=social, origin="back_office", caption=caption,
                   platforms=platforms, post_by=at(-2, 12).date(), note="Sample social media post", created_by="Sample agency", sent_at=at(days_ago, 10))
        for position, (media_id, picture) in enumerate(sharable[:2]):
            add(models.TaskFile, post_id=task.id, position=position, media_id=media_id, file_name=f"sample-{position + 1}.png",
                content_type="image/png", size_bytes=len(_PICTURES[picture]), s3_key=storage.media_key(media_id),
                upload_status="uploaded")
        if answer:
            add(models.TaskUpdate, post_id=task.id, status=answer, link="", note="", at=at(days_ago - 1, 18))
    db.commit()
