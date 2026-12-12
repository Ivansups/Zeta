"""Synthetic demo dataset for the demo stand (S-17 / Issue #98)."""

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

DEMO_GROUP_NAME = "ФКН-241"
DEMO_GROUP_FACULTY = "Факультет компьютерных наук"
DEMO_GROUP_UNIVERSITY = "Воронежский государственный университет"

DEMO_ADMIN_TELEGRAM_ID = 910_000_001
DEMO_ELDER_TELEGRAM_ID = 910_000_002
DEMO_HELPER_TELEGRAM_ID = 910_000_003
DEMO_CURATOR_TELEGRAM_ID = 910_000_004
DEMO_STUDENT_1_TELEGRAM_ID = 910_000_005
DEMO_STUDENT_2_TELEGRAM_ID = 910_000_006


@dataclass(frozen=True)
class DemoAccount:
    """Demo user with a stable synthetic Telegram ID."""

    telegram_id: int
    display_name: str
    username: str
    role: str
    subgroup: int | None = None


DEMO_ACCOUNTS: tuple[DemoAccount, ...] = (
    DemoAccount(
        telegram_id=DEMO_ADMIN_TELEGRAM_ID,
        display_name="Демо-администратор",
        username="demo_admin",
        role="admin",
    ),
    DemoAccount(
        telegram_id=DEMO_ELDER_TELEGRAM_ID,
        display_name="Алексей Старостин",
        username="demo_elder",
        role="elder",
    ),
    DemoAccount(
        telegram_id=DEMO_HELPER_TELEGRAM_ID,
        display_name="Мария Соколова",
        username="demo_helper",
        role="helper",
    ),
    DemoAccount(
        telegram_id=DEMO_CURATOR_TELEGRAM_ID,
        display_name="Куратор группы",
        username="demo_curator",
        role="curator",
    ),
    DemoAccount(
        telegram_id=DEMO_STUDENT_1_TELEGRAM_ID,
        display_name="Иван Иванов",
        username="demo_student_1",
        role="student",
        subgroup=1,
    ),
    DemoAccount(
        telegram_id=DEMO_STUDENT_2_TELEGRAM_ID,
        display_name="Анна Смирнова",
        username="demo_student_2",
        role="student",
        subgroup=2,
    ),
)

DEMO_TELEGRAM_IDS: frozenset[int] = frozenset(
    account.telegram_id for account in DEMO_ACCOUNTS
)


@dataclass(frozen=True)
class DemoPair:
    """Synthetic timetable slot of the demo group."""

    day_of_week: str
    pair_number: int
    start_time: str
    end_time: str
    subject: str
    week_parity: str = "both"
    subgroup: int | None = None
    subject_id: str | None = None
    teacher: str | None = None
    teacher_title: str | None = None
    room: str | None = None
    building: str | None = None
    is_online: bool = False
    lesson_type: str = "other"
    notes: tuple[str, ...] = ()


DEMO_PAIRS: tuple[DemoPair, ...] = (
    DemoPair(
        day_of_week="Понедельник",
        pair_number=1,
        start_time="09:00",
        end_time="10:30",
        subject="Математический анализ",
        teacher="Мария Волкова",
        teacher_title="доцент",
        room="ауд. 312",
        building="корпус 1",
        lesson_type="lecture",
    ),
    DemoPair(
        day_of_week="Понедельник",
        pair_number=2,
        start_time="10:45",
        end_time="12:15",
        subject="Программирование на Python",
        teacher="Алексей Савин",
        teacher_title="старший преподаватель",
        room="ауд. 405",
        building="корпус 2",
        lesson_type="lab",
        subgroup=1,
        week_parity="denominator",
    ),
    DemoPair(
        day_of_week="Понедельник",
        pair_number=3,
        start_time="12:30",
        end_time="14:00",
        subject="Физика",
        teacher="Игорь Петров",
        teacher_title="преподаватель",
        room="ауд. 210",
        lesson_type="practice",
        subgroup=2,
    ),
    DemoPair(
        day_of_week="Вторник",
        pair_number=1,
        start_time="09:00",
        end_time="10:30",
        subject="Информатика",
        teacher="Ольга Кузнецова",
        teacher_title="старший преподаватель",
        room="ауд. 118",
        lesson_type="seminar",
    ),
    DemoPair(
        day_of_week="Вторник",
        pair_number=2,
        start_time="10:45",
        end_time="12:15",
        subject="Биология",
        teacher="Анна Смирнова",
        teacher_title="ассистент",
        room="ауд. 301",
        lesson_type="lecture",
    ),
    DemoPair(
        day_of_week="Среда",
        pair_number=1,
        start_time="09:00",
        end_time="10:30",
        subject="Иностранный язык",
        teacher="Елена Новикова",
        teacher_title="преподаватель",
        room="ауд. 105",
        lesson_type="practice",
        subgroup=2,
    ),
    DemoPair(
        day_of_week="Среда",
        pair_number=2,
        start_time="10:45",
        end_time="12:15",
        subject="Web-разработка",
        teacher="Дмитрий Орлов",
        teacher_title="доцент",
        room="ауд. 402",
        lesson_type="lab",
        subgroup=1,
        week_parity="numerator",
    ),
    DemoPair(
        day_of_week="Четверг",
        pair_number=1,
        start_time="09:00",
        end_time="10:30",
        subject="Химия",
        teacher="Сергей Лебедев",
        teacher_title="преподаватель",
        room="ауд. 215",
        lesson_type="lecture",
    ),
    DemoPair(
        day_of_week="Пятница",
        pair_number=1,
        start_time="09:00",
        end_time="10:30",
        subject="Физическая культура",
        teacher="Павел Семёнов",
        teacher_title="ассистент",
        room="спортзал",
        lesson_type="practice",
    ),
)


@dataclass(frozen=True)
class DemoHomework:
    """Synthetic homework assignment with an optional bound schedule slot."""

    title: str
    description: str
    subject: str | None = None
    subgroup: int | None = None
    schedule_pair: DemoPair | None = None
    deadline: datetime = field(
        default_factory=lambda: datetime.now(UTC) + timedelta(days=3)
    )


DEMO_HOMEWORKS: tuple[DemoHomework, ...] = (
    DemoHomework(
        title="Лабораторная работа №3: мини-веб-приложение",
        description=(
            "Соберите работоспособное мини-приложение по варианту с API "
            "и сдайте код вместе с отчётом."
        ),
        subject="Web-разработка",
        subgroup=1,
        schedule_pair=DemoPair(
            day_of_week="Среда",
            pair_number=2,
            start_time="10:45",
            end_time="12:15",
            subject="Web-разработка",
            subgroup=1,
            week_parity="numerator",
            teacher="Дмитрий Орлов",
            room="ауд. 402",
            lesson_type="lab",
        ),
        deadline=datetime.now(UTC) + timedelta(days=2),
    ),
    DemoHomework(
        title="Отчёт по лабораторной работе №2",
        description=(
            "Опишите ход решения задачи, приложите фрагменты кода "
            "и комментарии преподавателя."
        ),
        subject="Программирование на Python",
        subgroup=1,
        schedule_pair=DemoPair(
            day_of_week="Понедельник",
            pair_number=2,
            start_time="10:45",
            end_time="12:15",
            subject="Программирование на Python",
            subgroup=1,
            week_parity="denominator",
            teacher="Алексей Савин",
            room="ауд. 405",
            lesson_type="lab",
        ),
        deadline=datetime.now(UTC) + timedelta(days=4),
    ),
    DemoHomework(
        title="Семинар по информатике: презентация",
        description=(
            "Подготовьте презентацию по теме семинара и выступите перед группой."
        ),
        subject="Информатика",
        subgroup=2,
        schedule_pair=DemoPair(
            day_of_week="Вторник",
            pair_number=1,
            start_time="09:00",
            end_time="10:30",
            subject="Информатика",
            subgroup=None,
            teacher="Ольга Кузнецова",
            room="ауд. 118",
            lesson_type="seminar",
        ),
        deadline=datetime.now(UTC) + timedelta(days=6),
    ),
    DemoHomework(
        title="Итоговая контрольная по физике",
        description=(
            "Решите задачи контрольной и сдайте лист с решениями в аудиторию."
        ),
        subject="Физика",
        subgroup=None,
        schedule_pair=DemoPair(
            day_of_week="Понедельник",
            pair_number=3,
            start_time="12:30",
            end_time="14:00",
            subject="Физика",
            subgroup=2,
            teacher="Игорь Петров",
            room="ауд. 210",
            lesson_type="practice",
        ),
        deadline=datetime.now(UTC) + timedelta(days=9),
    ),
    DemoHomework(
        title="Составить конспект по математике",
        description="Сделайте конспект лекции и решите задачи для самопроверки.",
        subject="Математический анализ",
        subgroup=None,
        schedule_pair=DemoPair(
            day_of_week="Понедельник",
            pair_number=1,
            start_time="09:00",
            end_time="10:30",
            subject="Математический анализ",
            subgroup=None,
            teacher="Мария Волкова",
            room="ауд. 312",
            lesson_type="lecture",
        ),
        deadline=datetime.now(UTC) + timedelta(days=11),
    ),
)
