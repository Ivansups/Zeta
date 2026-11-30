"""Tests for canonical schedule day/time normalization."""

import pytest
from pydantic import ValidationError

from backend.schedule.normalization import normalize_day_of_week, normalize_time
from backend.schedule.schemas import SchedulePairCreate, SchedulePairUpdate


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Понедельник", "Понедельник"),
        ("понедельник ", "Понедельник"),
        ("ПН", "Понедельник"),
        ("Пон.", "Понедельник"),
        ("пн.", "Понедельник"),
        ("monday", "Понедельник"),
        ("MONDAY", "Понедельник"),
        ("Среда", "Среда"),
        ("ср", "Среда"),
        ("wednesday", "Среда"),
        ("Суббота", "Суббота"),
        ("sat", "Суббота"),
    ],
)
def test_normalize_day_of_week(raw: str, expected: str) -> None:
    assert normalize_day_of_week(raw) == expected


@pytest.mark.parametrize("raw", ["", "  ", "праздник", "понедельник-вторник"])
def test_normalize_day_of_week_rejects_unknown_values(raw: str) -> None:
    with pytest.raises(ValueError):
        normalize_day_of_week(raw)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("09:30", "09:30"),
        ("9:30", "09:30"),
        ("09:30:00", "09:30"),
        ("9.30", "09:30"),
        (" 10:00 ", "10:00"),
        ("23:59", "23:59"),
        ("0:05", "00:05"),
    ],
)
def test_normalize_time(raw: str, expected: str) -> None:
    assert normalize_time(raw) == expected


@pytest.mark.parametrize("raw", ["", "25:00", "10:75", "утро", "10-20"])
def test_normalize_time_rejects_invalid_values(raw: str) -> None:
    with pytest.raises(ValueError):
        normalize_time(raw)


def test_create_schema_normalizes_day_and_time() -> None:
    pair = SchedulePairCreate(
        day_of_week="monday",
        pair_number=1,
        start_time="9:30",
        end_time="11:00",
        subject="Матан",
    )

    assert pair.day_of_week == "Понедельник"
    assert pair.start_time == "09:30"
    assert pair.end_time == "11:00"


def test_update_schema_normalizes_only_provided_fields() -> None:
    update = SchedulePairUpdate(day_of_week="tuesday")

    assert update.day_of_week == "Вторник"
    assert update.start_time is None


def test_create_schema_rejects_unknown_day() -> None:
    with pytest.raises(ValidationError):
        SchedulePairCreate(
            day_of_week="праздник",
            pair_number=1,
            start_time="09:30",
            end_time="11:00",
            subject="Матан",
        )
