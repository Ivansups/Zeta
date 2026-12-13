"use client";

import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ScheduleSkeleton } from "@/components/ui/skeleton";
import {
  api,
  type ApiHomework,
  type ApiSchedulePair,
  type ApiSchedulePairCreate,
  type ApiSchedulePairUpdate,
} from "@/lib/api";
import { deadlineDate, deadlineToIso, formatDeadline, localIsoDate } from "@/lib/dates";
import { assignHomeworks } from "@/lib/homework-match";
import { canManageHomework } from "@/lib/permissions";
import { lessonKindOf, lessonLocationOf, pairMatchesParity } from "@/lib/schedule";
import type { HomeworkDraft, Lesson, Subgroup } from "@/lib/types";
import {
  WEEK_DAYS,
  buildWeekDays,
  currentDayName,
  currentStudyWeek,
  formatDayCaption,
  stepDay,
  studyWeekParity,
  weekMonday,
  weekOffsetFor,
} from "@/lib/week";

import { HomeworkEditor } from "./homework-editor";
import { HomeworkView, type HomeworkViewData } from "./homework-view";
import { useUser } from "./user-provider";
import { LessonCard } from "./lesson-card";
import { OnboardingCard } from "./onboarding-card";
import { ScheduleExcelModal } from "./schedule-excel-modal";
import { SchedulePairEditor } from "./schedule-pair-editor";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACCENTS = ["blue", "green", "coral", "violet"] as const;

function weekdayDate(dayName: string, reference: Date, weekOffset = 0): Date {
  const targetIndex = WEEK_DAYS.indexOf(dayName as (typeof WEEK_DAYS)[number]);
  if (targetIndex === -1) {
    return reference;
  }
  const monday = weekMonday(reference, weekOffset);
  const next = new Date(monday);
  next.setDate(monday.getDate() + targetIndex);
  return next;
}

function pairsLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return `${count} пара`;
  }
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) {
    return `${count} пары`;
  }
  return `${count} пар`;
}

function mapApiPairToLesson(
  pair: ApiSchedulePair,
  homework: ApiHomework | undefined,
  date: string,
): Lesson {
  return {
    id: pair.id,
    date,
    dayLabel: pair.day_of_week,
    time: pair.start_time.slice(0, 5),
    endTime: pair.end_time.slice(0, 5),
    subject: pair.subject,
    teacher: [pair.teacher_title, pair.teacher].filter(Boolean).join(" ") || "—",
    location: lessonLocationOf(pair) ?? "—",
    kind: lessonKindOf(pair),
    subgroup: (pair.subgroup as Subgroup) || "all",
    accent: ACCENTS[(pair.pair_number - 1) % ACCENTS.length],
    homework: homework
      ? {
          id: homework.id,
          description: homework.description,
          dueDate: deadlineDate(homework.deadline),
          subgroup: (homework.subgroup as Subgroup) || "all",
          isPersonal: Boolean(homework.is_personal),
        }
      : undefined,
  };
}

export function ScheduleDashboard(): React.JSX.Element {
  const { user } = useUser();
  const today = useMemo(() => new Date(), []);
  const [selectedDay, setSelectedDay] = useState<string>(currentDayName(today));
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [subgroupChoice, setSubgroupChoice] = useState<Subgroup | "all" | null>(
    null,
  );
  const [view, setView] = useState<"day" | "week">("day");
  const [weekPairs, setWeekPairs] = useState<ApiSchedulePair[]>([]);
  const [homeworks, setHomeworks] = useState<ApiHomework[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const groupId = user?.group_id ?? undefined;
  const groupName = user?.group_name || weekPairs[0]?.group_name || "";
  const canManage = user ? canManageHomework(user) : false;
  const subgroup =
    subgroupChoice ?? (user?.subgroup_number === 2 ? 2 : 1);
  const userRole = user?.role ?? null;
  const [pairEditorState, setPairEditorState] = useState<{
    open: boolean;
    initialPair: ApiSchedulePair | null;
    initialDay: string;
  }>({ open: false, initialPair: null, initialDay: "Понедельник" });
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    forcePersonal?: boolean;
    initialData?: {
      id?: string;
      lessonId?: string;
      lessonDate?: string;
      subgroup?: Subgroup | "all";
      description?: string;
      dueDate?: string;
      isPersonal?: boolean;
    } | null;
  }>({ open: false, initialData: null });
  const [viewingLesson, setViewingLesson] = useState<Lesson | null>(null);
  type PendingDeletion = {
    id: string;
    type: "homework" | "pair";
    item: ApiHomework | ApiSchedulePair;
    title: string;
  };

  const [savedMessage, setSavedMessage] = useState("");
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletion | null>(null);
  const pendingDeletionRef = useRef<PendingDeletion | null>(null);
  const committedDeletionRef = useRef<string | null>(null);
  const deletionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitPendingDeletion = useCallback(
    async (pending: PendingDeletion, keepalive = false): Promise<void> => {
      if (committedDeletionRef.current === pending.id) {
        return;
      }
      committedDeletionRef.current = pending.id;
      try {
        if (pending.type === "homework") {
          await (keepalive
            ? api.deleteHomework(pending.id, { keepalive: true })
            : api.deleteHomework(pending.id));
        } else {
          await (keepalive
            ? api.deleteSchedulePair(pending.id, { keepalive: true })
            : api.deleteSchedulePair(pending.id));
        }
    } catch (err) {
      committedDeletionRef.current = null;
      if (pending.type === "homework") {
        setHomeworks((prev) =>
          prev.some((item) => item.id === pending.id)
            ? prev
            : [...prev, pending.item as ApiHomework],
        );
      } else {
        setWeekPairs((prev) =>
          prev.some((item) => item.id === pending.id)
            ? prev
            : [...prev, pending.item as ApiSchedulePair],
        );
      }
      pendingDeletionRef.current = null;
      setPendingDeletion(null);
      setSavedMessage(
        err instanceof Error ? `Не удалось удалить: ${err.message}` : "Не удалось удалить",
      );
    }
  }, []);

  const clearPendingDeletionTimer = useCallback(() => {
    if (deletionTimerRef.current) {
      clearTimeout(deletionTimerRef.current);
      deletionTimerRef.current = null;
    }
  }, []);

  const schedulePendingDeletion = useCallback(
    (pending: PendingDeletion): void => {
      pendingDeletionRef.current = pending;
      setPendingDeletion(pending);
      deletionTimerRef.current = setTimeout(() => {
        deletionTimerRef.current = null;
        if (pendingDeletionRef.current?.id === pending.id) {
          pendingDeletionRef.current = null;
          setPendingDeletion(null);
        }
        void commitPendingDeletion(pending);
      }, 5000);
    },
    [commitPendingDeletion],
  );

  useEffect(() => {
    return () => {
      const pending = pendingDeletionRef.current;
      if (!pending) {
        return;
      }
      clearPendingDeletionTimer();
      void commitPendingDeletion(pending, true);
    };
  }, [clearPendingDeletionTimer, commitPendingDeletion]);

  function handleUndoDeletion(): void {
    if (!pendingDeletion) return;
    clearPendingDeletionTimer();
    pendingDeletionRef.current = null;
    if (pendingDeletion.type === "homework") {
      setHomeworks((prev) => [...prev, pendingDeletion.item as ApiHomework]);
    } else {
      setWeekPairs((prev) => [...prev, pendingDeletion.item as ApiSchedulePair]);
    }
    setPendingDeletion(null);
    setSavedMessage("Удаление отменено");
  }

  function handleDismissDeletion(): void {
    if (!pendingDeletion) return;
    clearPendingDeletionTimer();
    pendingDeletionRef.current = null;
    setPendingDeletion(null);
    void commitPendingDeletion(pendingDeletion);
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadData(): Promise<void> {
      // The week and homework endpoints take the group from the access token,
      // so this no longer waits for the profile: one round trip instead of two.
      const [weekPairs_, homeworkList] = await Promise.all([
        api.getWeekSchedule({}, { signal: controller.signal }).catch(() => [] as ApiSchedulePair[]),
        api.getHomeworks(undefined, { signal: controller.signal }).catch(() => [] as ApiHomework[]),
      ]);
      if (controller.signal.aborted) {
        return;
      }

      setWeekPairs(weekPairs_);
      setHomeworks(homeworkList);
      setLoaded(true);

      const params = new URLSearchParams(window.location.search);
      const requestedLesson = params.get("lesson");
      const requestedDate = params.get("date");
      if (requestedLesson) {
        const pair = weekPairs_.find((item) => item.id === requestedLesson);
        if (pair) {
          setSelectedDay(pair.day_of_week);
        }
        setFocusedId(requestedLesson);
      }
      if (requestedDate) {
        const [year, month, day] = requestedDate.split("-").map(Number);
        if (year && month && day) {
          const picked = new Date(year, month - 1, day);
          setSelectedDay(currentDayName(picked));
          setWeekOffset(weekOffsetFor(picked, today));
        }
      }
    }

    void loadData();
    return () => {
      controller.abort();
    };
  }, [today]);

  useEffect(() => {
    if (!focusedId) {
      return;
    }
    document
      .getElementById(`lesson-${focusedId}`)
      ?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [focusedId, selectedDay, loaded]);

  useEffect(() => {
    if (savedMessage) {
      const timer = setTimeout(() => {
        setSavedMessage("");
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [savedMessage]);

  const visibleHomeworks = useMemo(
    () =>
      homeworks.filter(
        (hw) => subgroup === "all" || !hw.subgroup || hw.subgroup === subgroup,
      ),
    [homeworks, subgroup],
  );

  const selectedDate = weekdayDate(selectedDay, today, weekOffset);
  const weekParity = useMemo(
    () => studyWeekParity(weekdayDate(selectedDay, today, weekOffset)),
    [selectedDay, today, weekOffset],
  );

  const lessonsByDay = useMemo(() => {
    const datedPairs = weekPairs
      .filter((pair) => pairMatchesParity(pair, weekParity))
      .map((pair) => ({
        pair,
        date: localIsoDate(weekdayDate(pair.day_of_week, today, weekOffset)),
      }));
    const assigned = assignHomeworks(datedPairs, visibleHomeworks);

    const grouped = new Map<string, Lesson[]>();
    for (const { pair, date } of datedPairs) {
      const lesson = mapApiPairToLesson(pair, assigned.get(pair.id), date);
      if (lesson.subgroup !== "all" && subgroup !== "all" && lesson.subgroup !== subgroup) {
        continue;
      }
      const existing = grouped.get(pair.day_of_week);
      if (existing) {
        existing.push(lesson);
      } else {
        grouped.set(pair.day_of_week, [lesson]);
      }
    }
    return grouped;
  }, [weekPairs, weekParity, visibleHomeworks, subgroup, today, weekOffset]);

  const lessonsForDay = useCallback(
    (dayName: string): Lesson[] => lessonsByDay.get(dayName) ?? [],
    [lessonsByDay],
  );

  const dayLessons = useMemo(
    () => lessonsForDay(selectedDay),
    [lessonsForDay, selectedDay],
  );

  const upcomingHomeworks = useMemo(
    () =>
      [...visibleHomeworks]
        .filter((h) => Boolean(h.deadline))
        .sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""))
        .slice(0, 3),
    [visibleHomeworks],
  );

  const weekStrip = useMemo(
    () => buildWeekDays(today, weekOffset),
    [today, weekOffset],
  );

  function handleStepDay(delta: -1 | 1): void {
    const next = stepDay(selectedDay, weekOffset, delta);
    setSelectedDay(next.dayName);
    setWeekOffset(next.weekOffset);
  }

  function handleResetToday(): void {
    setWeekOffset(0);
    setSelectedDay(currentDayName(today));
  }

  function handleStepWeek(delta: -1 | 1): void {
    setWeekOffset((prev) => prev + delta);
  }

  function handlePickDate(iso: string): void {
    const [year, month, day] = iso.split("-").map(Number);
    if (!year || !month || !day) {
      return;
    }
    const picked = new Date(year, month - 1, day);
    setSelectedDay(currentDayName(picked));
    setWeekOffset(weekOffsetFor(picked, today));
  }

  const handleViewHomework = useCallback((lesson: Lesson): void => {
    setViewingLesson(lesson);
  }, []);

  function homeworkViewData(lesson: Lesson): HomeworkViewData {
    const homework = lesson.homework;
    return {
      title: lesson.subject,
      description: homework?.description ?? "",
      meta: [
        lesson.kind,
        `${lesson.time}–${lesson.endTime}`,
        lesson.location,
        homework?.dueDate ? `Сдать до ${formatDeadline(homework.dueDate)}` : "",
        lesson.subgroup === "all" ? "Вся группа" : `Подгруппа ${lesson.subgroup}`,
      ].filter(Boolean),
    };
  }

  const handleAddHomework = useCallback((lesson: Lesson): void => {
    setEditorState({
      open: true,
      initialData: {
        lessonId: lesson.id,
        lessonDate: lesson.date,
        subgroup: lesson.subgroup,
        dueDate: lesson.date,
        description: "",
      },
    });
  }, []);

  const handleEditHomework = useCallback((lesson: Lesson): void => {
    if (!lesson.homework) {
      return;
    }
    setEditorState({
      open: true,
      initialData: {
        id: lesson.homework.id,
        lessonId: lesson.id,
        lessonDate: lesson.date,
        subgroup: lesson.subgroup,
        dueDate: lesson.homework.dueDate ?? lesson.date,
        description: lesson.homework.description,
        isPersonal: lesson.homework.isPersonal,
      },
    });
  }, []);

  async function handleSave(draft: HomeworkDraft): Promise<void> {
    const lesson = draft.isPersonal
      ? undefined
      : weekPairs.find((pair) => pair.id === draft.lessonId);
    const subject = draft.subject || lesson?.subject || "Домашнее задание";
    const deadlineVal = draft.noDeadline || !draft.dueDate ? null : deadlineToIso(draft.dueDate);
    const pairId =
      !draft.isPersonal && UUID_PATTERN.test(draft.lessonId)
        ? draft.lessonId
        : undefined;
    const payload = {
      title: subject,
      description: draft.description,
      subject,
      deadline: deadlineVal,
      lesson_date: draft.isPersonal ? null : (draft.lessonDate ?? null),
      subgroup: draft.subgroup === "all" ? null : draft.subgroup,
      ...(pairId ? { schedule_pair_id: pairId } : {}),
      is_personal: draft.isPersonal,
    };

    if (draft.id) {
      await api.updateHomework(draft.id, payload);
      setHomeworks((prev) =>
        prev.map((item) =>
          item.id === draft.id
            ? {
                ...item,
                title: subject,
                description: draft.description,
                subject,
                deadline: payload.deadline,
                subgroup: payload.subgroup,
              }
            : item,
        ),
      );
      setSavedMessage(`Задание для «${subject}» обновлено`);
      return;
    }

    const saved = await api.createHomework(payload);
    setHomeworks((prev) => [
      ...prev,
      {
        ...saved,
        description: draft.description,
        subject,
        deadline: payload.deadline,
        subgroup: payload.subgroup,
        schedule_pair_id: saved.schedule_pair_id ?? payload.schedule_pair_id ?? null,
      },
    ]);
    setSavedMessage(`Задание для «${subject}» сохранено`);
  }

  async function handleDelete(homeworkId: string): Promise<void> {
    const target = homeworks.find((item) => item.id === homeworkId);
    if (!target) return;

    if (pendingDeletionRef.current) {
      clearPendingDeletionTimer();
      await commitPendingDeletion(pendingDeletionRef.current);
    }

    setHomeworks((prev) => prev.filter((item) => item.id !== homeworkId));

    schedulePendingDeletion({
      id: homeworkId,
      type: "homework",
      item: target,
      title: `Задание «${target.title || target.subject || "Задание"}» удалено`,
    });
  }

  async function handleSavePair(
    data: ApiSchedulePairCreate | ApiSchedulePairUpdate,
    pairId?: string,
  ): Promise<void> {
    if (pairId) {
      const updated = await api.updateSchedulePair(pairId, data);
      setWeekPairs((prev) => prev.map((p) => (p.id === pairId ? updated : p)));
      setSavedMessage(`Пара «${updated.subject}» обновлена`);
    } else {
      const created = await api.createSchedulePair({
        ...data,
        group_id: groupId,
      } as ApiSchedulePairCreate);
      setWeekPairs((prev) => [...prev, created]);
      setSavedMessage(`Пара «${created.subject}» добавлена в расписание`);
    }
  }

  const handleDeletePair = useCallback(
    async (pairId: string): Promise<void> => {
      const target = weekPairs.find((p) => p.id === pairId);
      if (!target) return;

      if (pendingDeletionRef.current) {
        clearPendingDeletionTimer();
        await commitPendingDeletion(pendingDeletionRef.current);
      }

      setWeekPairs((prev) => prev.filter((p) => p.id !== pairId));

      schedulePendingDeletion({
        id: pairId,
        type: "pair",
        item: target,
        title: `Пара «${target.subject}» удалена`,
      });
    },
    [weekPairs, clearPendingDeletionTimer, commitPendingDeletion, schedulePendingDeletion],
  );

  const handleEditPair = useCallback(
    (lesson: Lesson): void => {
      const pair = weekPairs.find((p) => p.id === lesson.id) || null;
      setPairEditorState({
        open: true,
        initialPair: pair,
        initialDay: pair?.day_of_week || selectedDay,
      });
    },
    [weekPairs, selectedDay],
  );

  async function handleImportComplete(): Promise<void> {
    if (!groupId) return;
    try {
      const pairs = await api.getWeekSchedule({ group_id: groupId });
      setWeekPairs(pairs);
      setSavedMessage("Расписание успешно импортировано");
    } catch {
      setSavedMessage("Расписание импортировано, но не удалось обновить список");
    }
  }

  if (loaded && user && !user.group_id) {
    return (
      <div className="page-wrap">
        <OnboardingCard />
      </div>
    );
  }

  return (
    <div className="page-wrap">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            {currentDayName(today)} · {formatDayCaption(today)}
          </p>
          <h1>Расписание</h1>
          <p className="page-subtitle">
            {[groupName || "Группа не выбрана", `${currentStudyWeek(today)} учебная неделя`]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {canManage ? (
          <div className="header-actions">
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setExcelModalOpen(true)}
              aria-label="Импорт расписания из Excel"
            >
              <FileSpreadsheet size={16} strokeWidth={1.8} />
              Импорт Excel
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() =>
                setPairEditorState({
                  open: true,
                  initialPair: null,
                  initialDay: selectedDay,
                })
              }
              aria-label="Добавить пару в расписание"
            >
              <Plus size={16} strokeWidth={2} />
              Пара
            </button>
            <button
              className="button button-primary"
              type="button"
              onClick={() =>
                setEditorState({ open: true, initialData: null })
              }
            >
              <Plus size={16} strokeWidth={2} />
              Добавить ДЗ
            </button>
          </div>
        ) : userRole && userRole !== "curator" ? (
          <div className="header-actions">
            <button
              className="button button-primary"
              type="button"
              onClick={() =>
                setEditorState({
                  open: true,
                  forcePersonal: true,
                  initialData: { isPersonal: true },
                })
              }
            >
              <Plus size={16} strokeWidth={2} />
              Добавить задачу
            </button>
          </div>
        ) : null}
      </header>

      <section className="schedule-toolbar" aria-label="Параметры расписания">
        <div className="segmented-control" role="group" aria-label="Период">
          <button
            className={view === "day" ? "is-active" : ""}
            type="button"
            onClick={() => setView("day")}
          >
            День
          </button>
          <button
            className={view === "week" ? "is-active" : ""}
            type="button"
            onClick={() => setView("week")}
          >
            Неделя
          </button>
        </div>

        <div className="segmented-control" role="group" aria-label="Неделя">
          <button
            className={weekParity === "numerator" ? "is-active" : ""}
            type="button"
            aria-pressed={weekParity === "numerator"}
            disabled
          >
            Числитель
          </button>
          <button
            className={weekParity === "denominator" ? "is-active" : ""}
            type="button"
            aria-pressed={weekParity === "denominator"}
            disabled
          >
            Знаменатель
          </button>
        </div>

        <div className="segmented-control" role="group" aria-label="Подгруппа">
          <button
            className={subgroup === "all" ? "is-active" : ""}
            type="button"
            onClick={() => setSubgroupChoice("all")}
          >
            Все
          </button>
          <button
            className={subgroup === 1 ? "is-active" : ""}
            type="button"
            onClick={() => setSubgroupChoice(1)}
          >
            Подгруппа 1
          </button>
          <button
            className={subgroup === 2 ? "is-active" : ""}
            type="button"
            onClick={() => setSubgroupChoice(2)}
          >
            Подгруппа 2
          </button>
        </div>
      </section>

      <nav className="calendar-nav-bar" aria-label="Навигация по неделям">
        <div className="calendar-week-switcher">
          <button
            type="button"
            className="icon-button"
            onClick={() => handleStepWeek(-1)}
            aria-label="Предыдущая неделя"
          >
            <ChevronLeft size={16} strokeWidth={2} />
            <span>Пред. неделя</span>
          </button>
          <div className="calendar-week-heading">
            <span>
              {formatDayCaption(weekStrip[0].date)} — {formatDayCaption(weekStrip[6].date)}
            </span>
            {weekOffset === 0 ? (
              <span className="current-week-tag">Текущая неделя</span>
            ) : (
              <button
                type="button"
                className="calendar-reset-btn"
                onClick={handleResetToday}
              >
                Вернуться к текущей
              </button>
            )}
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => handleStepWeek(1)}
            aria-label="Следующая неделя"
          >
            <ChevronRight size={16} strokeWidth={2} />
            <span>След. неделя</span>
          </button>
        </div>
        <label className="calendar-date-picker">
          <span>Дата</span>
          <input
            type="date"
            className="input-text"
            value={localIsoDate(selectedDate)}
            onChange={(event) => handlePickDate(event.target.value)}
          />
        </label>
      </nav>

      <div
        className="week-strip"
        aria-label={`Неделя ${weekStrip[0]?.dayNumber}–${weekStrip[6]?.dayNumber}`}
      >
        {weekStrip.map((day) => (
          <button
            className={day.dayName === selectedDay ? "is-active" : ""}
            type="button"
            key={day.date.toISOString()}
            onClick={() => setSelectedDay(day.dayName)}
            aria-label={`${day.dayName} ${day.dayNumber}`}
            aria-pressed={day.dayName === selectedDay}
          >
            <span>{day.label}</span>
            <strong>{day.dayNumber}</strong>
          </button>
        ))}
      </div>

      {view === "day" ? (
        <section className="day-layout">
          <div className="schedule-list">
            <div className="section-heading">
              <div>
                <h2>
                  {selectedDay}, {formatDayCaption(selectedDate)}
                </h2>
                <p>{pairsLabel(dayLessons.length)} в расписании</p>
              </div>
              <div className="day-nav-controls" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  aria-label="Предыдущий день"
                  onClick={() => handleStepDay(-1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={handleResetToday}
                >
                  Сегодня
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  aria-label="Следующий день"
                  onClick={() => handleStepDay(1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {!loaded ? (
              <ScheduleSkeleton withChrome={false} />
            ) : dayLessons.length === 0 ? (
              <div className="kanban-empty" style={{ textAlign: "center", padding: "32px 16px" }}>
                <p>На этот день пар нет</p>
                {canManage ? (
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{ marginTop: "12px" }}
                    onClick={() =>
                      setPairEditorState({
                        open: true,
                        initialPair: null,
                        initialDay: selectedDay,
                      })
                    }
                  >
                    <Plus size={14} /> Добавить пару
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                {dayLessons.map((lesson) => (
                  <LessonCard
                    key={lesson.id}
                    lesson={lesson}
                    focused={lesson.id === focusedId}
                    canManage={canManage}
                    onAddHomework={handleAddHomework}
                    onEditHomework={handleEditHomework}
                    onViewHomework={handleViewHomework}
                    onEditPair={canManage ? handleEditPair : undefined}
                  />
                ))}
                {canManage ? (
                  <button
                    type="button"
                    className="button button-secondary"
                    style={{
                      width: "100%",
                      marginTop: "12px",
                      borderStyle: "dashed",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "8px",
                    }}
                    onClick={() =>
                      setPairEditorState({
                        open: true,
                        initialPair: null,
                        initialDay: selectedDay,
                      })
                    }
                  >
                    <Plus size={14} /> Добавить пару на {selectedDay}
                  </button>
                ) : null}
              </>
            )}
          </div>

          <aside className="upcoming-panel">
            <div className="section-heading compact">
              <div>
                <p className="eyebrow">Дедлайны</p>
                <h2>Ближайшие ДЗ</h2>
              </div>
              <span className="count-badge">{upcomingHomeworks.length}</span>
            </div>

            {upcomingHomeworks.length === 0 ? (
              <p className="kanban-empty">Дедлайнов пока нет</p>
            ) : (
              upcomingHomeworks.map((homework) => (
                <article className="upcoming-item" key={homework.id}>
                  <div className="date-tile accent-blue">
                    <strong>{Number(deadlineDate(homework.deadline).slice(8, 10))}</strong>
                    <span>
                      {formatDeadline(homework.deadline).split(" ")[1]?.slice(0, 3)}
                    </span>
                  </div>
                  <div>
                    <strong>{homework.subject ?? homework.title}</strong>
                    <p>{homework.description}</p>
                    <span>{formatDeadline(homework.deadline)}</span>
                  </div>
                </article>
              ))
            )}

            <Link className="text-link" href="/homework">
              Все задания <ChevronRight size={15} strokeWidth={2} />
            </Link>
          </aside>
        </section>
      ) : (
        <section className="week-grid" aria-label="Расписание на неделю">
          {WEEK_DAYS.map((dayName) => {
            const dayLessonsForGrid = lessonsForDay(dayName);
            return (
              <div
                className={dayName === selectedDay ? "week-column is-current" : "week-column"}
                key={dayName}
              >
                <div className="week-column-title">
                  <span>{dayName}</span>
                  <strong>{weekdayDate(dayName, today, weekOffset).getDate()}</strong>
                </div>
                {dayLessonsForGrid.length === 0 ? (
                  <p className="kanban-empty">Пар нет</p>
                ) : (
                  dayLessonsForGrid.map((lesson) => (
                    <article className={`week-lesson accent-${lesson.accent}`} key={`${dayName}-${lesson.id}`}>
                      <span>{lesson.time}</span>
                      <strong>{lesson.subject}</strong>
                      <small>{lesson.location}</small>
                      {lesson.homework ? (
                        <BookOpen size={14} strokeWidth={1.8} aria-label="Есть домашнее задание" />
                      ) : null}
                      {canManage ? (
                        <div className="week-lesson-actions">
                          <button
                            type="button"
                            className="icon-button"
                            onClick={() => handleEditPair(lesson)}
                            aria-label={`Редактировать пару ${lesson.subject}`}
                            title="Редактировать пару"
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      ) : null}
                    </article>
                  ))
                )}
              </div>
            );
          })}
        </section>
      )}

      {pendingDeletion ? (
        <div
          key={pendingDeletion.id}
          className="toast toast-undo"
          role="status"
          aria-live="polite"
        >
          <svg
            className="toast-undo-ring"
            viewBox="0 0 20 20"
            width="20"
            height="20"
            aria-hidden="true"
          >
            <circle className="toast-undo-ring-track" cx="10" cy="10" r="7.5" />
            <circle className="toast-undo-ring-fill" cx="10" cy="10" r="7.5" />
          </svg>
          <span>{pendingDeletion.title}</span>
          <button
            type="button"
            className="button button-sm button-secondary"
            onClick={handleUndoDeletion}
          >
            Отменить
          </button>
          <button
            type="button"
            className="icon-button"
            style={{
              background: "transparent",
              border: "none",
              color: "inherit",
              cursor: "pointer",
              padding: "2px",
              display: "inline-flex",
              alignItems: "center",
            }}
            aria-label="Закрыть"
            onClick={handleDismissDeletion}
          >
            <X size={16} />
          </button>
        </div>
      ) : savedMessage ? (
        <div className="toast" role="status">
          {savedMessage}
        </div>
      ) : null}
      {viewingLesson?.homework ? (
        <HomeworkView
          data={homeworkViewData(viewingLesson)}
          onClose={() => setViewingLesson(null)}
        />
      ) : null}
      <HomeworkEditor
        open={editorState.open}
        lessons={dayLessons}
        forcePersonal={editorState.forcePersonal}
        initialData={editorState.initialData}
        onClose={() => setEditorState({ open: false, initialData: null })}
        onSave={handleSave}
        onDelete={canManage ? handleDelete : undefined}
        onParse={api.parseHomework}
      />
      <SchedulePairEditor
        open={pairEditorState.open}
        initialDay={pairEditorState.initialDay}
        initialPair={pairEditorState.initialPair}
        groupId={groupId}
        onClose={() =>
          setPairEditorState({ open: false, initialPair: null, initialDay: selectedDay })
        }
        onSave={handleSavePair}
        onDelete={handleDeletePair}
      />
      <ScheduleExcelModal
        open={excelModalOpen}
        groupId={groupId}
        groupName={groupName}
        canPickGroup={userRole === "admin"}
        onClose={() => setExcelModalOpen(false)}
        onImportComplete={handleImportComplete}
      />
    </div>
  );
}
