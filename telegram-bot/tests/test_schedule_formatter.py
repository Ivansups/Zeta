from telegram_bot.api_models import SchedulePair
from telegram_bot.formatters import format_week_schedule


def _pair(
    *,
    day_of_week: str = "Понедельник",
    pair_number: int = 1,
    week_parity: str = "both",
    subgroup: int | None = None,
    subject: str = "Матан",
    teacher: str | None = "Иванов",
    room: str | None = "401",
) -> SchedulePair:
    return SchedulePair(
        id="11111111-1111-1111-1111-111111111111",
        group_id="22222222-2222-2222-2222-222222222222",
        group_name="IU5-11B",
        subgroup=subgroup,
        day_of_week=day_of_week,
        pair_number=pair_number,
        start_time="09:00",
        end_time="10:30",
        week_parity=week_parity,
        subject=subject,
        teacher=teacher,
        room=room,
    )


def test_format_week_schedule_groups_by_day_in_order() -> None:
    pairs = [
        _pair(day_of_week="Вторник", pair_number=2, subject="Физика"),
        _pair(day_of_week="Понедельник", pair_number=1),
        _pair(day_of_week="Вторник", pair_number=1, subject="История"),
    ]

    text = format_week_schedule(pairs)

    assert text.index("Понедельник") < text.index("Вторник")
    assert text.index("История") < text.index("Физика")
    assert "Матан" in text


def test_format_week_schedule_labels_week_parity() -> None:
    pairs = [
        _pair(week_parity="both"),
        _pair(week_parity="numerator", pair_number=2),
        _pair(week_parity="denominator", pair_number=3),
    ]

    text = format_week_schedule(pairs)

    assert "каждая неделя" in text
    assert "числитель" in text
    assert "знаменатель" in text


def test_format_week_schedule_marks_subgroups() -> None:
    pairs = [
        _pair(subgroup=None, subject="Лекция"),
        _pair(subgroup=1, pair_number=2, subject="Семинар"),
        _pair(subgroup=2, pair_number=2, subject="Лаба"),
    ]

    text = format_week_schedule(pairs)

    assert "Лекция" in text
    assert "подгруппа 1" in text
    assert "подгруппа 2" in text


def test_format_week_schedule_warns_when_subgroup_unknown() -> None:
    text = format_week_schedule([_pair()], subgroup_known=False)

    assert "подгруппа не указана" in text.lower()


def test_format_week_schedule_handles_empty_week() -> None:
    assert "нет" in format_week_schedule([]).lower()


def test_format_week_schedule_escapes_html() -> None:
    text = format_week_schedule([_pair(subject="Матан <b>", room="401 & 402")])

    assert "&lt;b&gt;" in text
    assert "&amp;" in text
