"""Canonical values for schedule days and lesson times.

The database stores a single canonical form for both, so that sorting, filtering
and the slot uniqueness constraint never depend on how a client spelled a value.
"""

import re

DAYS_OF_WEEK: tuple[str, ...] = (
    "Понедельник",
    "Вторник",
    "Среда",
    "Четверг",
    "Пятница",
    "Суббота",
    "Воскресенье",
)

_DAY_ALIASES: dict[str, str] = {
    "понедельник": "Понедельник",
    "пн": "Понедельник",
    "пон": "Понедельник",
    "monday": "Понедельник",
    "mon": "Понедельник",
    "вторник": "Вторник",
    "вт": "Вторник",
    "втор": "Вторник",
    "tuesday": "Вторник",
    "tue": "Вторник",
    "среда": "Среда",
    "ср": "Среда",
    "wednesday": "Среда",
    "wed": "Среда",
    "четверг": "Четверг",
    "чт": "Четверг",
    "чет": "Четверг",
    "thursday": "Четверг",
    "thu": "Четверг",
    "пятница": "Пятница",
    "пт": "Пятница",
    "пят": "Пятница",
    "friday": "Пятница",
    "fri": "Пятница",
    "суббота": "Суббота",
    "сб": "Суббота",
    "суб": "Суббота",
    "saturday": "Суббота",
    "sat": "Суббота",
    "воскресенье": "Воскресенье",
    "вс": "Воскресенье",
    "воскр": "Воскресенье",
    "sunday": "Воскресенье",
    "sun": "Воскресенье",
}

_TIME_PATTERN = re.compile(r"^(\d{1,2})[:.](\d{2})(?::\d{2})?$")


def normalize_group_name(value: str) -> str:
    """Collapse the stray whitespace present in timetable headers."""
    return " ".join(value.split())


def normalize_day_of_week(value: str) -> str:
    """Convert any supported day spelling into the canonical Russian name."""
    key = value.strip().strip(".,").lower()
    canonical = _DAY_ALIASES.get(key)
    if canonical is None:
        msg = f"Неизвестный день недели: {value!r}"
        raise ValueError(msg)
    return canonical


def normalize_time(value: str) -> str:
    """Convert a time into the zero-padded ``HH:MM`` form."""
    match = _TIME_PATTERN.match(value.strip())
    if match is None:
        msg = f"Некорректное время: {value!r}, ожидается HH:MM"
        raise ValueError(msg)

    hours, minutes = int(match.group(1)), int(match.group(2))
    if hours > 23 or minutes > 59:
        msg = f"Некорректное время: {value!r}, ожидается HH:MM"
        raise ValueError(msg)
    return f"{hours:02d}:{minutes:02d}"
