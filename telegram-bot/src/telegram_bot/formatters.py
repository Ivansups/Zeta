"""Text formatting for homework drafts and answers."""

import html
from collections import OrderedDict

from telegram_bot.api_models import (
    AskResponse,
    ConfirmedHomework,
    HomeworkDraft,
    HomeworkItem,
    SchedulePair,
)

DATE_FORMAT = "%d.%m.%Y"
DATETIME_FORMAT = "%d.%m.%Y %H:%M"
WEEK_DAYS = (
    "Понедельник",
    "Вторник",
    "Среда",
    "Четверг",
    "Пятница",
    "Суббота",
)
WEEK_PARITY_LABELS = {
    "both": "каждая неделя",
    "numerator": "числитель",
    "denominator": "знаменатель",
}


def _format_deadline(draft: HomeworkDraft | ConfirmedHomework) -> str | None:
    if draft.deadline is None:
        return None
    return draft.deadline.strftime(DATETIME_FORMAT)


def format_draft_card(draft: HomeworkDraft) -> str:
    """Render a homework draft card with HTML markup for Telegram."""
    deadline = _format_deadline(draft) or "не указан"
    subgroup = (
        f"Подгруппа {draft.subgroup}" if draft.subgroup is not None else "Вся группа"
    )
    lines = [
        "🗒 <b>Предпросмотр домашнего задания</b>",
        "",
        f"📚 <b>Предмет:</b> {html.escape(draft.subject)}",
        f"⏰ <b>Срок сдачи:</b> {deadline}",
        f"👥 <b>Подгруппа:</b> {subgroup}",
    ]
    if draft.pair_number is not None:
        lines.append(f"🏫 <b>Пара:</b> {draft.pair_number}")
    lines.extend(
        [
            "",
            "📝 <b>Задание:</b>",
            html.escape(draft.description),
            "",
            "Проверь распознанные поля — можно подтвердить, переписать или отменить.",
        ]
    )
    return "\n".join(lines)


def format_confirmation(confirmed: ConfirmedHomework) -> str:
    """Render a success message after homework is saved."""
    header = (
        "📨 <b>ДЗ отправлено на модерацию</b>"
        if confirmed.status == "pending"
        else "✅ <b>ДЗ сохранено</b>"
    )
    lines = [
        header,
        f"📚 <b>Предмет:</b> {html.escape(confirmed.subject)}",
    ]
    deadline = _format_deadline(confirmed)
    if deadline is not None:
        lines.append(f"⏰ <b>Срок сдачи:</b> {deadline}")
    if confirmed.pair_number is not None:
        lines.append(f"🏫 <b>Пара:</b> {confirmed.pair_number}")
    if confirmed.subgroup is not None:
        lines.append(f"👥 <b>Подгруппа:</b> {confirmed.subgroup}")
    if confirmed.status == "pending":
        lines.append("")
        lines.append("Староста проверит и опубликует задание для группы.")
    return "\n".join(lines)


def _format_item(item: HomeworkItem) -> str:
    text = f"• {html.escape(item.subject)} — {html.escape(item.description)}"
    if item.subgroup is not None:
        text += f" (подгруппа {item.subgroup})"
    return text


def format_ask_response(response: AskResponse) -> str:
    """Render an LLM answer followed by homework grouped by day."""
    if not response.items:
        return html.escape(response.answer)

    groups: OrderedDict[str, list[HomeworkItem]] = OrderedDict()
    undated: list[HomeworkItem] = []
    for item in response.items:
        if item.deadline is None:
            undated.append(item)
            continue
        day = item.deadline.strftime(DATE_FORMAT)
        groups.setdefault(day, []).append(item)

    lines = [html.escape(response.answer), "", "📚 <b>Задания:</b>"]
    for day, items in groups.items():
        lines.append(f"<b>{day}</b>")
        lines.extend(_format_item(item) for item in items)
    if undated:
        lines.append("<b>Без даты</b>")
        lines.extend(_format_item(item) for item in undated)
    return "\n".join(lines)


def _format_pair(pair: SchedulePair) -> str:
    subject = html.escape(pair.subject)
    details = [f"{pair.start_time}–{pair.end_time}"]  # noqa: RUF001
    if pair.teacher:
        details.append(html.escape(pair.teacher))
    if pair.room:
        details.append(f"ауд. {html.escape(pair.room)}")
    if pair.is_online:
        details.append("онлайн")
    parity = WEEK_PARITY_LABELS.get(pair.week_parity, pair.week_parity)
    line = f"{pair.pair_number}. <b>{subject}</b> ({', '.join(details)}) — {parity}"
    if pair.subgroup is not None:
        line += f", подгруппа {pair.subgroup}"
    return line


def format_week_schedule(pairs: list[SchedulePair], subgroup_known: bool = True) -> str:
    """Render a weekly schedule grouped by day.

    Both week parities are shown with explicit labels: the bot has no source of
    the current week parity yet.
    TODO(backend): expose the current week parity so this can be filtered.
    """
    if not pairs:
        return "📅 На эту неделю пар нет."  # noqa: RUF001

    by_day: dict[str, list[SchedulePair]] = {}
    for pair in pairs:
        by_day.setdefault(pair.day_of_week, []).append(pair)

    ordered_days = [d for d in WEEK_DAYS if d in by_day]
    ordered_days.extend(d for d in by_day if d not in WEEK_DAYS)

    lines = ["📅 <b>Расписание на неделю</b>"]
    if not subgroup_known:
        lines.append(
            "⚠️ Подгруппа не указана: показаны пары обеих подгрупп. "
            "Укажи подгруппу в веб-кабинете."
        )
    for day in ordered_days:
        lines.append("")
        lines.append(f"<b>{html.escape(day)}</b>")
        day_pairs = sorted(by_day[day], key=lambda p: (p.pair_number, p.subgroup or 0))
        lines.extend(_format_pair(p) for p in day_pairs)
    return "\n".join(lines)
