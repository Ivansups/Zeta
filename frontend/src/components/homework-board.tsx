"use client";

import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Inbox,
  MapPin,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { HomeworkDescription } from "@/components/homework-description";
import { HomeworkSkeleton, SkeletonBlock } from "@/components/ui/skeleton";
import { HomeworkEditor } from "@/components/homework-editor";
import { HomeworkView, type HomeworkViewData } from "@/components/homework-view";
import {
  api,
  type ApiHomework,
  type ApiSchedulePair,
} from "@/lib/api";
import { deadlineDate, deadlineToIso, formatDeadline, localIsoDate } from "@/lib/dates";
import {
  buildCalendarWeekColumns,
  buildHomeworkColumns,
  columnKeyForDeadline,
  getWeekMonday,
  type HomeworkColumnKey,
  type HomeworkViewMode,
} from "@/lib/homework-columns";
import { canManageHomework } from "@/lib/permissions";
import { lessonKindOf, lessonLocationOf } from "@/lib/schedule";
import type { HomeworkDraft, Lesson, Subgroup } from "@/lib/types";
import { addDays, currentDayName, formatDayCaption } from "@/lib/week";

import { HomeworkModerationModal } from "./homework-moderation-modal";
import { OnboardingCard } from "./onboarding-card";
import { useUser } from "./user-provider";

function homeworksLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return `${count} задание`;
  }
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) {
    return `${count} задания`;
  }
  return `${count} заданий`;
}

type BoardCard = {
  homework: ApiHomework;
  pair?: ApiSchedulePair;
  accent: "blue" | "green" | "coral" | "violet";
};

const ACCENTS = ["blue", "green", "coral", "violet"] as const;

function findPair(
  homework: ApiHomework,
  pairs: ApiSchedulePair[],
): ApiSchedulePair | undefined {
  if (homework.is_personal) {
    return undefined;
  }
  if (homework.schedule_pair_id) {
    const byId = pairs.find((pair) => pair.id === homework.schedule_pair_id);
    if (byId) {
      return byId;
    }
  }
  const matching = pairs.filter(
    (pair) =>
      pair.subject.toLowerCase() === (homework.subject ?? "").toLowerCase() &&
      (!homework.subgroup || homework.subgroup === pair.subgroup),
  );
  if (matching.length === 0) {
    return undefined;
  }
  if (matching.length === 1) {
    return matching[0];
  }
  if (homework.deadline) {
    const [y, m, d] = deadlineDate(homework.deadline).split("-").map(Number);
    const date = new Date(y, m - 1, d);
    const dayName = currentDayName(date);
    const onSameDay = matching.find(
      (pair) => pair.day_of_week.toLowerCase() === dayName.toLowerCase(),
    );
    if (onSameDay) {
      return onSameDay;
    }
  }
  return matching[0];
}

function mapPairsToEditorLessons(
  pairs: ApiSchedulePair[],
  today: Date,
): Lesson[] {
  const fallbackDate = localIsoDate(today);
  return pairs.map((pair, index) => ({
    id: pair.id,
    date: fallbackDate,
    dayLabel: pair.day_of_week,
    time: pair.start_time.slice(0, 5),
    endTime: pair.end_time.slice(0, 5),
    subject: pair.subject,
    teacher: [pair.teacher_title, pair.teacher].filter(Boolean).join(" ") || "Преподаватель",
    location: lessonLocationOf(pair) ?? "—",
    kind: lessonKindOf(pair),
    subgroup: pair.subgroup === 1 || pair.subgroup === 2 ? pair.subgroup : "all",
    accent: ACCENTS[index % ACCENTS.length],
  }));
}

type HomeworkCardProps = {
  card: BoardCard;
  currentUserId?: string | null;
  canManage?: boolean;
  onToggleCompletion?: (homeworkId: string) => Promise<void> | void;
  onSuggest?: (homeworkId: string) => Promise<void> | void;
  onRecall?: (homeworkId: string) => Promise<void> | void;
  onModerate?: (homework: ApiHomework) => void;
  onEdit?: (homework: ApiHomework) => void;
  onOpen?: (card: BoardCard) => void;
  onUpdateParticipant?: (
    homeworkId: string,
    userId: string,
    isSubmitted: boolean,
  ) => Promise<void> | void;
};

function HomeworkCard({
  card,
  currentUserId,
  canManage,
  onToggleCompletion,
  onSuggest,
  onRecall,
  onModerate,
  onEdit,
  onOpen,
  onUpdateParticipant,
}: HomeworkCardProps): React.JSX.Element {
  const { homework, pair, accent } = card;
  const kind = lessonKindOf(pair);
  const location = lessonLocationOf(pair);
  // The pair is the source of truth for the subject: homework keeps a copy
  // from creation time and goes stale after the pair is renamed.
  const title = pair?.subject ?? homework.subject ?? homework.title;

  const isAuthor = Boolean(
    currentUserId && homework.created_by_id === currentUserId,
  );
  const canEdit = Boolean(onEdit && (canManage || isAuthor));
  const canSuggest =
    isAuthor && homework.is_personal && homework.status !== "pending_approval";
  const canRecall = isAuthor && homework.status === "pending_approval";
  const canModerateAction = canManage && homework.status === "pending_approval";

  return (
    <article className={`homework-card accent-${accent}`}>
      <div className="homework-card-topline">
        <div className="homework-badge-row">
          <span className="homework-kind">{kind ?? "Задание"}</span>
          {homework.is_personal ? (
            <span className="homework-badge homework-badge-personal">Личное</span>
          ) : null}
          {homework.status === "pending_approval" ? (
            <span className="homework-badge homework-badge-pending">На модерации</span>
          ) : null}
          {homework.status === "rejected" ? (
            <span className="homework-badge homework-badge-rejected">Отклонено</span>
          ) : null}
          {homework.status === "recalled" ? (
            <span className="homework-badge homework-badge-recalled">Отозвано</span>
          ) : null}
        </div>
        <span className="homework-date">
          {homework.deadline ? (
            <CalendarDays size={13} strokeWidth={1.8} />
          ) : (
            <Inbox size={13} strokeWidth={1.8} />
          )}
          {formatDeadline(homework.deadline)}
        </span>
      </div>

      <div className="homework-card-title-row">
        {onToggleCompletion ? (
          <button
            type="button"
            className={`homework-complete-toggle${homework.is_completed ? " is-completed" : ""}`}
            onClick={() => onToggleCompletion(homework.id)}
            aria-label={
              homework.is_completed
                ? "Отметить невыполненным"
                : "Отметить выполненным"
            }
            title={
              homework.is_completed
                ? "Отметить невыполненным"
                : "Отметить выполненным"
            }
          >
            <CheckCircle2
              size={18}
              strokeWidth={homework.is_completed ? 2.5 : 1.8}
            />
          </button>
        ) : null}
        <h3 className={homework.is_completed ? "is-completed" : undefined}>
          {title}
        </h3>
      </div>

      <HomeworkDescription text={homework.description} />

      {homework.status === "rejected" && homework.moderation_comment ? (
        <div className="homework-rejection-note">
          <strong>Причина отклонения:</strong> {homework.moderation_comment}
        </div>
      ) : null}

      {pair ? (
        <p className="homework-location">
          <span>
            <Clock3 size={13} strokeWidth={1.8} />
            {pair.start_time.slice(0, 5)}–{pair.end_time.slice(0, 5)}
          </span>
          {location ? (
            <span>
              <MapPin size={13} strokeWidth={1.8} />
              {location}
            </span>
          ) : null}
        </p>
      ) : null}

      {homework.participants && homework.participants.length > 0 ? (
        <div className="homework-participants">
          <span className="homework-participants-label">Участники задания:</span>
          <div className="homework-participants-list">
            {homework.participants.map((p) => {
              const isMe = p.user_id === currentUserId;
              return (
                <button
                  key={p.user_id}
                  type="button"
                  disabled={!canManage}
                  className={`participant-chip${p.is_submitted ? " is-submitted" : ""}`}
                  onClick={
                    canManage && onUpdateParticipant
                      ? () =>
                          onUpdateParticipant(
                            homework.id,
                            p.user_id,
                            !p.is_submitted,
                          )
                      : undefined
                  }
                  title={
                    canManage
                      ? "Нажмите для смены статуса сдачи"
                      : undefined
                  }
                >
                  <span>
                    {isMe
                      ? "Вы"
                      : p.display_name || `Студент ${p.user_id.slice(0, 4)}`}
                  </span>
                  <span>{p.is_submitted ? "✓" : "—"}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="homework-card-footer homework-card-footer-stack">
        <div className="homework-card-footer-meta">
          <span className="homework-subgroup">
            {homework.subgroup
              ? `Подгруппа ${homework.subgroup}`
              : "Вся группа"}
          </span>
          {onOpen ? (
            <button
              type="button"
              className="homework-open-btn"
              onClick={() => onOpen(card)}
              aria-label={`Открыть задание ${title}`}
            >
              Открыть
            </button>
          ) : null}
          {pair ? (
            <Link
              className="homework-link"
              href={`/?lesson=${pair.id}&date=${homework.lesson_date?.slice(0, 10) ?? (homework.deadline ? deadlineDate(homework.deadline) : localIsoDate(new Date()))}`}
            >
              К паре <ChevronRight size={14} strokeWidth={2} />
            </Link>
          ) : null}
        </div>

        {canEdit || canSuggest || canRecall || canModerateAction ? (
          <div className="homework-card-actions">
            {canEdit ? (
              <button
                type="button"
                className="button button-sm button-secondary"
                onClick={() => onEdit?.(homework)}
              >
                <Pencil size={12} />
                Редактировать
              </button>
            ) : null}
            {canSuggest ? (
              <button
                type="button"
                className="button button-sm button-secondary"
                onClick={() => onSuggest?.(homework.id)}
              >
                <Send size={12} />
                Предложить в группу
              </button>
            ) : null}
            {canRecall ? (
              <button
                type="button"
                className="button button-sm button-secondary"
                onClick={() => onRecall?.(homework.id)}
              >
                <Undo2 size={12} />
                Отозвать
              </button>
            ) : null}
            {canModerateAction ? (
              <button
                type="button"
                className="button button-sm button-primary"
                onClick={() => onModerate?.(homework)}
              >
                <ShieldCheck size={12} />
                Модерация
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function cardViewData(card: BoardCard): HomeworkViewData {
  const { homework, pair } = card;
  return {
    title: pair?.subject ?? homework.subject ?? homework.title,
    description: homework.description,
    meta: [
      lessonKindOf(pair),
      pair ? `${pair.start_time.slice(0, 5)}–${pair.end_time.slice(0, 5)}` : "",
      lessonLocationOf(pair) ?? "",
      homework.deadline
        ? `Сдать до ${formatDeadline(homework.deadline)}`
        : "Без дедлайна",
      homework.subgroup ? `Подгруппа ${homework.subgroup}` : "Вся группа",
    ].filter(Boolean),
  };
}

/** Kanban and calendar board for group and personal homework tasks. */
export function HomeworkBoard(): React.JSX.Element {
  const { user } = useUser();
  const [viewMode, setViewMode] = useState<HomeworkViewMode>("timeline");
  const [subgroupChoice, setSubgroupChoice] = useState<Subgroup | "all" | null>(
    null,
  );
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [homeworks, setHomeworks] = useState<ApiHomework[] | null>(null);
  const [pairs, setPairs] = useState<ApiSchedulePair[]>([]);
  const [moderatingHomework, setModeratingHomework] =
    useState<ApiHomework | null>(null);
  const [viewingCard, setViewingCard] = useState<BoardCard | null>(null);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    forcePersonal: boolean;
    lockPersonal?: boolean;
    initialData: {
      id?: string;
      lessonId?: string;
      subject?: string;
      subgroup?: Subgroup | "all";
      description?: string;
      dueDate?: string;
      isPersonal?: boolean;
    } | null;
  }>({ open: false, forcePersonal: false, initialData: null });
  const [backlogOpen, setBacklogOpen] = useState(true);
  const [actionError, setActionError] = useState("");
  const [loaded, setLoaded] = useState(false);

  const currentUserId = user?.id ?? null;
  const userRole = user?.role ?? null;
  const canManage = user ? canManageHomework(user) : false;
  const subgroup =
    subgroupChoice ?? (user?.subgroup_number === 2 ? 2 : 1);
  const needsOnboarding = Boolean(user && !user.group_id);

  const today = useMemo(() => new Date(), []);
  const timelineColumns = useMemo(() => buildHomeworkColumns(today), [today]);
  const editorLessons = useMemo(
    () => mapPairsToEditorLessons(pairs, today),
    [pairs, today],
  );

  const currentMonday = useMemo(() => getWeekMonday(today), [today]);
  const selectedMonday = useMemo(
    () => addDays(currentMonday, weekOffset * 7),
    [currentMonday, weekOffset],
  );
  const selectedSunday = useMemo(
    () => addDays(selectedMonday, 6),
    [selectedMonday],
  );
  const calendarColumns = useMemo(
    () => buildCalendarWeekColumns(selectedMonday, today),
    [selectedMonday, today],
  );

  useEffect(() => {
    const controller = new AbortController();
    async function load(): Promise<void> {
      // The homework and schedule endpoints take the group from the token, so
      // both requests start immediately, in parallel with the shared profile.
      const [list, weekPairs] = await Promise.all([
        api.getHomeworks(undefined, { signal: controller.signal }).catch(() => [] as ApiHomework[]),
        api.getWeekSchedule({}, { signal: controller.signal }).catch(() => [] as ApiSchedulePair[]),
      ]);
      if (controller.signal.aborted) {
        return;
      }
      setHomeworks(list);
      setPairs(weekPairs);
      setLoaded(true);
    }
    void load();
    return () => {
      controller.abort();
    };
  }, []);

  function openEditModal(homework: ApiHomework): void {
    setEditorState({
      open: true,
      forcePersonal: false,
      lockPersonal: !canManage,
      initialData: {
        id: homework.id,
        lessonId: homework.schedule_pair_id ?? undefined,
        subject: homework.subject ?? homework.title,
        subgroup:
          homework.subgroup === 1 || homework.subgroup === 2
            ? homework.subgroup
            : "all",
        description: homework.description,
        dueDate: homework.deadline ? deadlineDate(homework.deadline) : undefined,
        isPersonal: homework.is_personal,
      },
    });
  }

  async function handleSaveHomework(draft: HomeworkDraft): Promise<void> {
    const lesson = draft.isPersonal
      ? undefined
      : pairs.find((pair) => pair.id === draft.lessonId);
    const subject =
      draft.subject ||
      lesson?.subject ||
      (draft.isPersonal ? "Личная задача" : "Домашнее задание");
    const deadlineVal =
      draft.noDeadline || !draft.dueDate ? null : deadlineToIso(draft.dueDate);
    const pairId =
      !draft.isPersonal && draft.lessonId ? draft.lessonId : null;
    const payload = {
      title: subject,
      description: draft.description,
      subject,
      deadline: deadlineVal,
      subgroup: draft.subgroup === "all" ? null : draft.subgroup,
      ...(draft.id
        ? { schedule_pair_id: pairId }
        : pairId
          ? { schedule_pair_id: pairId }
          : {}),
      is_personal: Boolean(draft.isPersonal),
    };

    if (draft.id) {
      const updated = await api.updateHomework(draft.id, payload);
      setHomeworks((prev) =>
        prev ? prev.map((hw) => (hw.id === draft.id ? updated : hw)) : null,
      );
      return;
    }

    const created = await api.createHomework(payload);
    setHomeworks((prev) => (prev ? [...prev, created] : [created]));
  }

  async function handleDeleteHomework(homeworkId: string): Promise<void> {
    await api.deleteHomework(homeworkId);
    setHomeworks((prev) =>
      prev ? prev.filter((hw) => hw.id !== homeworkId) : null,
    );
  }

  async function handleToggleCompletion(homeworkId: string): Promise<void> {
    setActionError("");
    try {
      const res = await api.toggleHomeworkCompletion(homeworkId);
      setHomeworks((prev) =>
        prev
          ? prev.map((hw) =>
              hw.id === homeworkId
                ? { ...hw, is_completed: res.is_completed }
                : hw,
            )
          : null,
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Не удалось изменить статус выполнения",
      );
    }
  }

  async function handleSuggest(homeworkId: string): Promise<void> {
    setActionError("");
    try {
      const updated = await api.suggestHomework(homeworkId);
      setHomeworks((prev) =>
        prev ? prev.map((hw) => (hw.id === homeworkId ? updated : hw)) : null,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Не удалось предложить задание",
      );
    }
  }

  async function handleRecall(homeworkId: string): Promise<void> {
    setActionError("");
    try {
      const updated = await api.recallHomework(homeworkId);
      setHomeworks((prev) =>
        prev ? prev.map((hw) => (hw.id === homeworkId ? updated : hw)) : null,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Не удалось отозвать задание",
      );
    }
  }

  async function handleModerate(
    homeworkId: string,
    data: Parameters<typeof api.moderateHomework>[1],
  ): Promise<void> {
    const updated = await api.moderateHomework(homeworkId, data);
    if (data.action === "reject") {
      setHomeworks((prev) =>
        prev ? prev.filter((hw) => hw.id !== homeworkId) : null,
      );
      return;
    }
    setHomeworks((prev) =>
      prev ? prev.map((hw) => (hw.id === homeworkId ? updated : hw)) : null,
    );
  }

  async function handleUpdateParticipant(
    homeworkId: string,
    userId: string,
    isSubmitted: boolean,
  ): Promise<void> {
    setActionError("");
    try {
      const updatedPart = await api.updateParticipantStatus(
        homeworkId,
        userId,
        isSubmitted,
      );
      setHomeworks((prev) =>
        prev
          ? prev.map((hw) => {
              if (hw.id !== homeworkId) return hw;
              const participants = (hw.participants || []).map((p) =>
                p.user_id === userId ? updatedPart : p,
              );
              return { ...hw, participants };
            })
          : null,
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Не удалось изменить статус сдачи",
      );
    }
  }

  const cards = useMemo<BoardCard[]>(() => {
    if (!homeworks) {
      return [];
    }
    return homeworks
      .filter(
        (hw) =>
          hw.is_personal ||
          subgroup === "all" ||
          !hw.subgroup ||
          hw.subgroup === subgroup,
      )
      .sort((a, b) => {
        if (!a.deadline && !b.deadline) return 0;
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;
        return a.deadline.localeCompare(b.deadline);
      })
      .map((hw, index) => ({
        homework: hw,
        pair: findPair(hw, pairs),
        accent: ACCENTS[index % ACCENTS.length],
      }));
  }, [homeworks, subgroup, pairs]);

  const cardsByColumn = useMemo(() => {
    const grouped: Record<HomeworkColumnKey, BoardCard[]> = {
      overdue: [],
      today: [],
      tomorrow: [],
      later: [],
      backlog: [],
    };
    cards.forEach((card) => {
      grouped[columnKeyForDeadline(card.homework.deadline, today)].push(card);
    });
    return grouped;
  }, [cards, today]);

  const cardsByDay = useMemo(() => {
    const map = new Map<string, BoardCard[]>();
    calendarColumns.forEach((col) => map.set(col.date, []));
    cards.forEach((card) => {
      if (!card.homework.deadline) return;
      const date = deadlineDate(card.homework.deadline);
      const list = map.get(date);
      if (list) {
        list.push(card);
      }
    });
    return map;
  }, [cards, calendarColumns]);

  const weekCardsCount = useMemo(() => {
    let count = 0;
    calendarColumns.forEach((col) => {
      count += cardsByDay.get(col.date)?.length ?? 0;
    });
    return count;
  }, [calendarColumns, cardsByDay]);

  if (loaded && needsOnboarding) {
    return <OnboardingCard />;
  }

  const canCreatePersonal = Boolean(userRole && userRole !== "curator" && !canManage);

  return (
    <section className="homework-board" aria-label="Канбан домашних заданий">
      <div className="homework-board-toolbar">
        <div>
          <p className="eyebrow">
            {viewMode === "timeline" ? "По срокам сдачи" : "По дням недели"}
          </p>
          <h2>
            {viewMode === "timeline"
              ? "Ближайшие задания"
              : "Задания на неделю"}
          </h2>
          <p className="page-subtitle">
            {viewMode === "timeline"
              ? "Срочные дедлайны и долги в одном месте"
              : "Распределение заданий по учебным дням недели"}
          </p>
        </div>
        <div className="homework-board-controls">
          <div
            className="segmented-control"
            role="group"
            aria-label="Режим просмотра"
          >
            <button
              className={viewMode === "timeline" ? "is-active" : ""}
              type="button"
              onClick={() => setViewMode("timeline")}
            >
              По срокам
            </button>
            <button
              className={viewMode === "days" ? "is-active" : ""}
              type="button"
              onClick={() => setViewMode("days")}
            >
              По дням недели
            </button>
          </div>

          <div
            className="segmented-control"
            role="group"
            aria-label="Подгруппа"
          >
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

          {canManage ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() =>
                setEditorState({
                  open: true,
                  forcePersonal: false,
                  initialData: null,
                })
              }
            >
              <Plus size={16} strokeWidth={2} />
              Добавить ДЗ
            </button>
          ) : canCreatePersonal ? (
            <button
              type="button"
              className="button button-primary"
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
          ) : null}
        </div>
      </div>

      {viewMode === "days" ? (
        <nav className="calendar-nav-bar" aria-label="Навигация по неделям">
          <div className="calendar-week-switcher">
            <button
              type="button"
              className="icon-button"
              onClick={() => setWeekOffset((prev) => prev - 1)}
              aria-label="Предыдущая неделя"
            >
              <ChevronLeft size={16} strokeWidth={2} />
              <span>Пред. неделя</span>
            </button>
            <div className="calendar-week-heading">
              <span>
                {formatDayCaption(selectedMonday)} —{" "}
                {formatDayCaption(selectedSunday)}
              </span>
              {weekOffset === 0 ? (
                <span className="current-week-tag">Текущая неделя</span>
              ) : (
                <button
                  type="button"
                  className="calendar-reset-btn"
                  onClick={() => setWeekOffset(0)}
                >
                  Вернуться к текущей
                </button>
              )}
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={() => setWeekOffset((prev) => prev + 1)}
              aria-label="Следующая неделя"
            >
              <span>След. неделя</span>
              <ChevronRight size={16} strokeWidth={2} />
            </button>
          </div>
        </nav>
      ) : null}

      <div className="homework-board-summary">
        {!loaded ? (
          <>
            <SkeletonBlock className="skeleton-w-80 skeleton-h-sm" />
            <span className="summary-dot" aria-hidden="true" />
            <SkeletonBlock className="skeleton-w-140 skeleton-h-sm" />
          </>
        ) : viewMode === "timeline" ? (
          <>
            <span>{homeworksLabel(cards.length)}</span>
            <span className="summary-dot" aria-hidden="true" />
            <span>Актуальный список</span>
          </>
        ) : (
          <>
            <span>{homeworksLabel(weekCardsCount)} на выбранную неделю</span>
            <span className="summary-dot" aria-hidden="true" />
            <span>Всего активных: {cards.length}</span>
          </>
        )}
      </div>

      {!loaded ? (
        <HomeworkSkeleton />
      ) : viewMode === "timeline" ? (
        <div
          className="kanban-grid"
          style={
            { "--kanban-cols": timelineColumns.length } as React.CSSProperties
          }
        >
          {timelineColumns.map((column) => {
            const columnCards = cardsByColumn[column.key];
            return (
              <section
                className="kanban-column"
                key={column.key}
                aria-label={column.title}
              >
                <header className="kanban-column-header">
                  <div>
                    <h2>{column.title}</h2>
                    <p>{column.caption}</p>
                  </div>
                  <span
                    className="count-badge"
                    aria-label={`${columnCards.length} заданий`}
                  >
                    {columnCards.length}
                  </span>
                </header>
                <div className="kanban-card-list">
                  {columnCards.length ? (
                    columnCards.map((card) => (
                      <HomeworkCard
                        key={card.homework.id}
                        card={card}
                        currentUserId={currentUserId}
                        canManage={canManage}
                        onToggleCompletion={handleToggleCompletion}
                        onSuggest={handleSuggest}
                        onRecall={handleRecall}
                        onModerate={setModeratingHomework}
                        onEdit={openEditModal}
                        onOpen={setViewingCard}
                        onUpdateParticipant={handleUpdateParticipant}
                      />
                    ))
                  ) : (
                    <p className="kanban-empty">Заданий на этот день нет</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div
          className="kanban-grid is-calendar"
          style={
            { "--kanban-cols": calendarColumns.length } as React.CSSProperties
          }
        >
          {calendarColumns.map((column) => {
            const columnCards = cardsByDay.get(column.date) ?? [];
            return (
              <section
                className={`kanban-column ${column.isToday ? "is-today" : ""}`}
                key={column.date}
                aria-label={`${column.title}, ${column.caption}`}
              >
                <header className="kanban-column-header">
                  <div>
                    <div className="column-title-row">
                      <h2>{column.title}</h2>
                      {column.isToday ? (
                        <span className="today-badge">Сегодня</span>
                      ) : null}
                    </div>
                    <p>{column.caption}</p>
                  </div>
                  <span
                    className="count-badge"
                    aria-label={`${columnCards.length} заданий`}
                  >
                    {columnCards.length}
                  </span>
                </header>
                <div className="kanban-card-list">
                  {columnCards.length ? (
                    columnCards.map((card) => (
                      <HomeworkCard
                        key={card.homework.id}
                        card={card}
                        currentUserId={currentUserId}
                        canManage={canManage}
                        onToggleCompletion={handleToggleCompletion}
                        onSuggest={handleSuggest}
                        onRecall={handleRecall}
                        onModerate={setModeratingHomework}
                        onEdit={openEditModal}
                        onOpen={setViewingCard}
                        onUpdateParticipant={handleUpdateParticipant}
                      />
                    ))
                  ) : (
                    <p className="kanban-empty">Заданий на этот день нет</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {viewMode === "days" && cardsByColumn.backlog.length ? (
        <p className="calendar-backlog-hint">
          В бэклоге: {cardsByColumn.backlog.length}
        </p>
      ) : null}

      <section className="homework-backlog" aria-label="Без срока">
        <button
          type="button"
          className="homework-backlog-toggle"
          aria-expanded={backlogOpen}
          onClick={() => setBacklogOpen((prev) => !prev)}
        >
          <span>Без срока</span>
          <span className="count-badge">
            {cardsByColumn.backlog.length}
          </span>
        </button>
        {backlogOpen ? (
          <div className="homework-backlog-list">
            {cardsByColumn.backlog.length ? (
              cardsByColumn.backlog.map((card) => (
                <HomeworkCard
                  key={card.homework.id}
                  card={card}
                  currentUserId={currentUserId}
                  canManage={canManage}
                  onToggleCompletion={handleToggleCompletion}
                  onSuggest={handleSuggest}
                  onRecall={handleRecall}
                  onModerate={setModeratingHomework}
                  onEdit={openEditModal}
                  onOpen={setViewingCard}
                  onUpdateParticipant={handleUpdateParticipant}
                />
              ))
            ) : (
              <p className="kanban-empty">Нет задач без срока</p>
            )}
          </div>
        ) : null}
      </section>

      {actionError ? (
        <div className="toast" role="alert">
          {actionError}
        </div>
      ) : null}

      {viewingCard ? (
        <HomeworkView
          data={cardViewData(viewingCard)}
          onClose={() => setViewingCard(null)}
        />
      ) : null}

      <HomeworkEditor
        open={editorState.open}
        lessons={editorLessons}
        forcePersonal={editorState.forcePersonal}
        lockPersonal={editorState.lockPersonal}
        initialData={editorState.initialData}
        onClose={() =>
          setEditorState({ open: false, forcePersonal: false, lockPersonal: false, initialData: null })
        }
        onSave={handleSaveHomework}
        onDelete={editorState.initialData?.id ? handleDeleteHomework : undefined}
        onParse={api.parseHomework}
      />

      {moderatingHomework ? (
        <HomeworkModerationModal
          key={moderatingHomework.id}
          homework={moderatingHomework}
          open={true}
          onClose={() => setModeratingHomework(null)}
          onModerate={handleModerate}
        />
      ) : null}
    </section>
  );
}
