"use client";

import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Plus,
  Send,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TouchEvent } from "react";

import {
  api,
  markSessionActive,
  type ApiHomework,
  type ApiSchedulePair,
  type ApiSchedulePairCreate,
  type ApiSchedulePairUpdate,
  type ApiUser,
} from "@/lib/api";
import { deadlineToIso, formatDeadline, localIsoDate } from "@/lib/dates";
import { assignHomeworks, isApprovedGroupHomework } from "@/lib/homework-match";
import { canManageHomework } from "@/lib/permissions";
import { lessonKindOf, pairMatchesParity } from "@/lib/schedule";
import { getTelegramWebApp } from "@/lib/telegram-web-app";
import type { HomeworkDraft, Lesson, Subgroup } from "@/lib/types";
import {
  buildWeekDays,
  formatDayCaption,
  stepDay,
  studyWeekParity,
} from "@/lib/week";

import { HomeworkEditor } from "./homework-editor";
import { HomeworkModerationModal } from "./homework-moderation-modal";
import { HomeworkView, type HomeworkViewData } from "./homework-view";
import { LessonCard } from "./lesson-card";
import { OnboardingCard } from "./onboarding-card";
import { SchedulePairEditor } from "./schedule-pair-editor";

type MiniAppStatus = "authenticating" | "ready" | "error";

type MiniAppUser = {
  id?: string;
  telegram_id?: number;
  display_name?: string | null;
  role?: ApiUser["role"] | null;
  group_id?: string | null;
  subgroup_number?: number | null;
};

type TelegramWebAppAuthResponse = {
  access_token: string;
  user: MiniAppUser;
};

const SWIPE_THRESHOLD_PX = 48;

function cleanToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const trimmed = token.trim();
  const withoutPrefix = trimmed.startsWith("invite_")
    ? trimmed.slice("invite_".length)
    : trimmed;
  try {
    return decodeURIComponent(withoutPrefix).trim() || null;
  } catch {
    return withoutPrefix.trim() || null;
  }
}

export function readInviteToken(): string | null {
  if (typeof window !== "undefined") {
    const searchParams = new URLSearchParams(window.location.search);
    const fromSearch =
      searchParams.get("tgWebAppStartParam") ??
      searchParams.get("invite") ??
      searchParams.get("token");
    if (fromSearch) {
      const cleaned = cleanToken(fromSearch);
      if (cleaned) return cleaned;
    }

    if (window.location.hash) {
      const hashStr = window.location.hash.replace(/^#/, "");
      const queryPart = hashStr.includes("?")
        ? hashStr.slice(hashStr.indexOf("?") + 1)
        : hashStr;
      const hashParams = new URLSearchParams(queryPart);
      const fromHash =
        hashParams.get("tgWebAppStartParam") ??
        hashParams.get("invite") ??
        hashParams.get("token");
      if (fromHash) {
        const cleaned = cleanToken(fromHash);
        if (cleaned) return cleaned;
      }
    }
  }

  const startParam = getTelegramWebApp()?.initDataUnsafe?.start_param;
  return cleanToken(startParam);
}

function mapApiPairToLesson(
  pair: ApiSchedulePair,
  homework: ApiHomework | undefined,
  date: string,
): Lesson {
  const accentMap: Record<number, "blue" | "green" | "coral" | "violet"> = {
    1: "blue",
    2: "green",
    3: "coral",
    4: "violet",
  };

  return {
    id: pair.id,
    date,
    dayLabel: `${pair.day_of_week}`,
    time: pair.start_time.slice(0, 5),
    endTime: pair.end_time.slice(0, 5),
    subject: pair.subject,
    teacher: [pair.teacher_title, pair.teacher].filter(Boolean).join(" ") || "Преподаватель",
    location: pair.room ? `ауд. ${pair.room}` : pair.is_online ? "Онлайн" : "Корпус 1",
    kind: lessonKindOf(pair),
    subgroup: (pair.subgroup as Subgroup) || "all",
    accent: accentMap[pair.pair_number] || "blue",
    homework: homework
      ? {
          id: homework.id,
          description: homework.description,
          dueDate: homework.deadline ? homework.deadline.slice(0, 10) : "",
          subgroup: (homework.subgroup as Subgroup) || "all",
          isPersonal: Boolean(homework.is_personal),
        }
      : undefined,
  };
}

function MiniAppSkeletonList(): React.JSX.Element {
  return (
    <div className="tg-lessons" data-testid="tg-skeleton-lessons" aria-busy="true">
      {[1, 2, 3].map((item) => (
        <div key={item} className="tg-skeleton-lesson">
          <div className="tg-skeleton-time">
            <span className="skeleton-bar" style={{ width: 44, height: 12 }} />
            <span className="skeleton-bar" style={{ width: 34, height: 10 }} />
          </div>
          <div className="tg-skeleton-main">
            <span className="skeleton-bar" style={{ width: "32%", height: 12 }} />
            <span className="skeleton-bar" style={{ width: "74%", height: 18 }} />
            <span className="skeleton-bar" style={{ width: "52%", height: 12 }} />
            <span className="skeleton-bar" style={{ width: "44%", height: 28, marginTop: 4 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TelegramMiniApp(): React.JSX.Element {
  const today = useMemo(() => new Date(), []);
  const defaultDayIndex = (today.getDay() + 6) % 7;

  const [status, setStatus] = useState<MiniAppStatus>("authenticating");
  const [userProfile, setUserProfile] = useState<MiniAppUser | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [initData, setInitData] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState("");
  const [weekOffset, setWeekOffset] = useState(0);
  const [dayIndex, setDayIndex] = useState(defaultDayIndex);
  const [subgroupFilter, setSubgroupFilter] = useState<Subgroup | "all">("all");
  const [apiPairs, setApiPairs] = useState<ApiSchedulePair[]>([]);
  const [homeworks, setHomeworks] = useState<ApiHomework[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [viewingLesson, setViewingLesson] = useState<Lesson | null>(null);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    initialData?: {
      id?: string;
      lessonId?: string;
      lessonDate?: string;
      subject?: string;
      subgroup?: Subgroup | "all";
      description?: string;
      dueDate?: string;
      isPersonal?: boolean;
    } | null;
  }>({ open: false, initialData: null });
  const [pairEditorState, setPairEditorState] = useState<{
    open: boolean;
    initialPair: ApiSchedulePair | null;
  }>({ open: false, initialPair: null });
  const [moderatingHomework, setModeratingHomework] = useState<ApiHomework | null>(null);

  const touchStartX = useRef<number | null>(null);

  const userName = userProfile?.display_name || "Студент";
  const groupId = userProfile?.group_id ?? undefined;
  const canManage = userProfile?.role
    ? canManageHomework({
        id: userProfile.id ?? "",
        telegram_id: userProfile.telegram_id ?? 0,
        role: userProfile.role,
      })
    : false;

  const loadLessons = useCallback(
    async (nextGroupId?: string | null, subgroup?: number | null): Promise<void> => {
      setLoadError("");
      setLoadingLessons(true);
      try {
        const [pairs, loadedHomeworks] = await Promise.all([
          api.getWeekSchedule({
            group_id: nextGroupId || undefined,
            subgroup: subgroup || undefined,
          }),
          api.getHomeworks({
            group_id: nextGroupId || undefined,
            subgroup: subgroup || undefined,
          }),
        ]);
        setApiPairs(pairs);
        setHomeworks(loadedHomeworks);
      } catch {
        setLoadError("Не удалось загрузить расписание. Потяните экран вниз, чтобы повторить.");
      } finally {
        setLoadingLessons(false);
      }
    },
    [],
  );

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const authenticate = useCallback(
    async (rawInitData: string): Promise<void> => {
      setStatus("authenticating");
      setErrorMessage("");

      try {
        const inviteToken = readInviteToken();
        let response = await fetch("/api/auth/telegram/webapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            init_data: rawInitData,
            ...(inviteToken ? { invite_token: inviteToken } : {}),
          }),
        });

        if (!isMountedRef.current) return;

        let inviteFailedMessage: string | null = null;
        if (!response.ok && inviteToken) {
          const errorData = (await response.json().catch(() => ({}))) as {
            detail?: string;
          };
          inviteFailedMessage = errorData.detail || "Не удалось применить приглашение";

          response = await fetch("/api/auth/telegram/webapp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ init_data: rawInitData }),
          });
          if (!isMountedRef.current) return;
        }

        if (!response.ok) {
          const errorData = (await response.json().catch(() => ({}))) as {
            detail?: string;
          };
          throw new Error(
            errorData.detail || "Не удалось авторизоваться через Telegram",
          );
        }

        const data = (await response.json()) as TelegramWebAppAuthResponse;
        if (!isMountedRef.current) return;
        markSessionActive();
        setUserProfile(data.user ?? null);
        if (data.user?.subgroup_number === 1 || data.user?.subgroup_number === 2) {
          setSubgroupFilter(data.user.subgroup_number);
        }
        setStatus("ready");

        if (inviteFailedMessage) {
          setInviteNotice(`Приглашение не применено: ${inviteFailedMessage}`);
        }

        if (data.user?.group_id === null) {
          return;
        }

        if (inviteFailedMessage) {
          await loadLessons(data.user?.group_id, data.user?.subgroup_number);
        } else if (inviteToken) {
          const [me] = await Promise.all([
            api.getMe().catch(() => null),
            loadLessons(data.user?.group_id, data.user?.subgroup_number),
          ]);
          if (!isMountedRef.current) return;
          const groupName = me?.group_name;
          const subgroup = me?.subgroup_number ?? data.user?.subgroup_number;
          setInviteNotice(
            `Вы вступили в группу${groupName ? ` «${groupName}»` : ""}${
              subgroup ? `, подгруппа ${subgroup}` : ""
            }.`,
          );
        } else {
          await loadLessons(data.user?.group_id, data.user?.subgroup_number);
        }
      } catch (error: unknown) {
        if (!isMountedRef.current) return;
        setErrorMessage(
          error instanceof Error ? error.message : "Ошибка авторизации через Telegram",
        );
        setStatus("error");
      }
    },
    [loadLessons],
  );

  const restoreSession = useCallback(async (): Promise<boolean> => {
    const me = await api.getMe();
    if (!me) {
      return false;
    }
    setUserProfile(me);
    if (me.subgroup_number === 1 || me.subgroup_number === 2) {
      setSubgroupFilter(me.subgroup_number);
    }
    setStatus("ready");
    if (me.group_id !== null) {
      await loadLessons(me.group_id, me.subgroup_number);
    }
    return true;
  }, [loadLessons]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap(): Promise<void> {
      await Promise.resolve();
      if (cancelled) {
        return;
      }

      const webApp = getTelegramWebApp();

      if (!webApp || webApp.platform === "unknown") {
        setErrorMessage(
          "Откройте Zeta внутри Telegram — Mini App авторизуется автоматически.",
        );
        setStatus("error");
        return;
      }

      webApp.ready?.();
      webApp.expand?.();

      if (!webApp.initData) {
        if (await restoreSession()) {
          return;
        }
        setErrorMessage(
          "Telegram не передал данные авторизации. Перезапустите Mini App.",
        );
        setStatus("error");
        return;
      }

      setInitData(webApp.initData);
      await authenticate(webApp.initData);
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [authenticate, restoreSession]);

  const miniAppDays = useMemo(
    () =>
      buildWeekDays(today, weekOffset).map((day) => ({
        isoDate: localIsoDate(day.date),
        weekday: day.label,
        dayName: day.dayName,
        date: day.dayNumber,
        label: `${day.dayName}, ${formatDayCaption(day.date)}`,
      })),
    [today, weekOffset],
  );

  const selectedDay = miniAppDays[dayIndex] ?? miniAppDays[0];
  const weekParity = studyWeekParity(new Date(selectedDay.isoDate));

  const realLessons = useMemo(() => {
    const datedPairs = apiPairs
      .filter((pair) => pairMatchesParity(pair, weekParity))
      .filter(
        (pair) =>
          subgroupFilter === "all" ||
          !pair.subgroup ||
          pair.subgroup === subgroupFilter,
      )
      .map((pair) => {
        const day = miniAppDays.find((item) => item.dayName === pair.day_of_week);
        return { pair, date: day?.isoDate ?? selectedDay.isoDate };
      });
    const assigned = assignHomeworks(datedPairs, homeworks);
    return datedPairs.map(({ pair, date }) =>
      mapApiPairToLesson(pair, assigned.get(pair.id), date),
    );
  }, [apiPairs, homeworks, weekParity, subgroupFilter, miniAppDays, selectedDay.isoDate]);

  const unboundHomeworks = useMemo(() => {
    const pairIds = new Set(apiPairs.map((pair) => pair.id));
    const boundIds = new Set(
      homeworks
        .filter(
          (hw) =>
            isApprovedGroupHomework(hw) &&
            hw.schedule_pair_id &&
            pairIds.has(hw.schedule_pair_id),
        )
        .map((hw) => hw.id),
    );
    return homeworks.filter((hw) => !boundIds.has(hw.id));
  }, [apiPairs, homeworks]);

  const dayLessons = useMemo(
    () => realLessons.filter((lesson) => lesson.dayLabel === selectedDay.dayName),
    [realLessons, selectedDay.dayName],
  );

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

  function moveDay(delta: -1 | 1): void {
    const next = stepDay(selectedDay.dayName, weekOffset, delta);
    const nextIdx = miniAppDays.findIndex((d) => d.dayName === next.dayName);
    setWeekOffset(next.weekOffset);
    setDayIndex(nextIdx >= 0 ? nextIdx : 0);
  }

  function handleTouchStart(event: TouchEvent<HTMLElement>): void {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: TouchEvent<HTMLElement>): void {
    const startX = touchStartX.current;
    touchStartX.current = null;
    const endX = event.changedTouches[0]?.clientX;

    if (startX === null || endX === undefined) {
      return;
    }

    const delta = startX - endX;
    if (Math.abs(delta) < SWIPE_THRESHOLD_PX) {
      return;
    }

    moveDay(delta > 0 ? 1 : -1);
  }

  async function refreshData(): Promise<void> {
    await loadLessons(
      groupId,
      subgroupFilter === "all" ? undefined : subgroupFilter,
    );
  }

  async function handleSaveHomework(draft: HomeworkDraft): Promise<void> {
    const subgroupVal =
      draft.subgroup === "all" || draft.subgroup === undefined ? null : draft.subgroup;
    const deadlineIso = deadlineToIso(draft.dueDate);
    const lessonDate = draft.isPersonal ? null : (draft.lessonDate ?? null);

    if (draft.id) {
      await api.updateHomework(draft.id, {
        title: draft.subject || "Домашнее задание",
        description: draft.description,
        subject: draft.subject,
        deadline: deadlineIso,
        lesson_date: lessonDate,
        subgroup: subgroupVal,
        is_personal: draft.isPersonal,
      });
    } else {
      await api.createHomework({
        group_id: groupId || "",
        schedule_pair_id: draft.lessonId || undefined,
        title: draft.subject || "Домашнее задание",
        description: draft.description,
        subject: draft.subject,
        deadline: deadlineIso,
        lesson_date: lessonDate,
        subgroup: subgroupVal,
        is_personal: draft.isPersonal ?? !canManage,
      });
    }
    setEditorState({ open: false, initialData: null });
    await refreshData();
  }

  async function handleDeleteHomework(homeworkId: string): Promise<void> {
    await api.deleteHomework(homeworkId);
    setEditorState({ open: false, initialData: null });
    await refreshData();
  }

  async function handleSavePair(
    data: ApiSchedulePairCreate | ApiSchedulePairUpdate,
    pairId?: string,
  ): Promise<void> {
    if (pairId) {
      await api.updateSchedulePair(pairId, data as ApiSchedulePairUpdate);
    } else {
      await api.createSchedulePair(data as ApiSchedulePairCreate);
    }
    setPairEditorState({ open: false, initialPair: null });
    await refreshData();
  }

  async function handleDeletePair(pairId: string): Promise<void> {
    await api.deleteSchedulePair(pairId);
    setPairEditorState({ open: false, initialPair: null });
    await refreshData();
  }

  async function handleModerateHomework(
    homeworkId: string,
    data: {
      action: "approve" | "reject";
      moderation_comment?: string;
      title?: string;
      description?: string;
      deadline?: string | null;
      subgroup?: number | null;
      subject?: string;
    },
  ): Promise<void> {
    await api.moderateHomework(homeworkId, data);
    setModeratingHomework(null);
    await refreshData();
  }

  if (status === "authenticating") {
    return (
      <div className="tg-app">
        <header className="tg-app-header">
          <div className="tg-app-brand">
            <span className="brand-mark" aria-hidden="true">
              <Send size={16} />
            </span>
            <span>Zeta</span>
          </div>
        </header>
        <main className="tg-app-main">
          <div className="tg-day-panel" role="status">
            <p className="eyebrow">Загрузка профиля Telegram...</p>
            <MiniAppSkeletonList />
          </div>
        </main>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="tg-app tg-app-status">
        <div className="tg-app-brand">
          <span className="brand-mark" aria-hidden="true">
            <Send size={18} />
          </span>
          <span>Zeta</span>
        </div>

        <div className="tg-state" role="alert">
          <AlertCircle size={24} />
          <p>{errorMessage}</p>
          {initData ? (
            <button
              className="button button-secondary"
              type="button"
              onClick={() => void authenticate(initData)}
            >
              Повторить
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (userProfile?.group_id === null) {
    return (
      <div className="tg-app">
        <header className="tg-app-header">
          <div className="tg-app-brand">
            <span className="brand-mark" aria-hidden="true">
              <Send size={16} />
            </span>
            <span>Zeta</span>
          </div>
          <span className="tg-app-user">{userName}</span>
        </header>
        <main className="tg-app-main">
          {inviteNotice ? (
            <div className="tg-invite-banner" role="status">
              <span>{inviteNotice}</span>
            </div>
          ) : null}
          <OnboardingCard redirectTo="/tg-app" />
        </main>
      </div>
    );
  }

  return (
    <div className="tg-app">
      <header className="tg-app-header">
        <div className="tg-app-brand">
          <span className="brand-mark" aria-hidden="true">
            <Send size={16} />
          </span>
          <span>Zeta</span>
        </div>
        <span className="tg-app-user">{userName}</span>
      </header>

      {inviteNotice ? (
        <div
          role="status"
          style={{
            margin: "0 16px 12px",
            padding: "10px 12px",
            borderRadius: "10px",
            background: "var(--accent-green-soft, #ecfdf5)",
            color: "var(--accent-green, #047857)",
            fontSize: "14px",
            fontWeight: 500,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span>{inviteNotice}</span>
          <button
            type="button"
            onClick={() => setInviteNotice("")}
            aria-label="Закрыть уведомление"
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "inherit",
              padding: "2px 6px",
              fontSize: "16px",
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        </div>
      ) : null}

      <main className="tg-app-main">
        <div className="tg-toolbar">
          <div className="segmented-control" role="group" aria-label="Чётность недели">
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
              className={subgroupFilter === "all" ? "is-active" : ""}
              type="button"
              onClick={() => setSubgroupFilter("all")}
            >
              Все
            </button>
            <button
              className={subgroupFilter === 1 ? "is-active" : ""}
              type="button"
              onClick={() => setSubgroupFilter(1)}
            >
              Подгруппа 1
            </button>
            <button
              className={subgroupFilter === 2 ? "is-active" : ""}
              type="button"
              onClick={() => setSubgroupFilter(2)}
            >
              Подгруппа 2
            </button>
          </div>
        </div>

        <div className="tg-app-days" role="group" aria-label="Дни недели">
          {miniAppDays.map((day, index) => (
            <button
              key={day.isoDate}
              className={index === dayIndex ? "is-active" : ""}
              type="button"
              aria-label={day.label}
              aria-pressed={index === dayIndex}
              onClick={() => setDayIndex(index)}
            >
              <span>{day.weekday}</span>
              <strong>{day.date}</strong>
            </button>
          ))}
        </div>

        <section
          className="tg-day-panel"
          data-testid="tg-day-panel"
          aria-label={selectedDay.label}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <header className="tg-day-header">
            <div>
              <p className="eyebrow">{selectedDay.label}</p>
              <h1>Расписание</h1>
              <p className="page-subtitle">
                {dayLessons.length ? `${dayLessons.length} пары` : "Пар нет"}
              </p>
            </div>
            <div className="tg-day-buttons">
              <button
                className="icon-button"
                type="button"
                aria-label="Предыдущий день"
                onClick={() => moveDay(-1)}
              >
                <ChevronLeft size={18} strokeWidth={1.8} />
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="Следующий день"
                onClick={() => moveDay(1)}
              >
                <ChevronRight size={18} strokeWidth={1.8} />
              </button>
            </div>
          </header>

          <div className="tg-actions-bar">
            <button
              type="button"
              className="button button-primary"
              onClick={() =>
                setEditorState({
                  open: true,
                  initialData: { isPersonal: !canManage },
                })
              }
            >
              <Plus size={16} />
              Добавить ДЗ
            </button>
            {canManage ? (
              <button
                type="button"
                className="button button-secondary"
                onClick={() =>
                  setPairEditorState({ open: true, initialPair: null })
                }
              >
                <Plus size={16} />
                Добавить пару
              </button>
            ) : null}
          </div>

          {loadError ? (
            <div className="tg-empty" role="alert">
              <p>{loadError}</p>
            </div>
          ) : null}

          {loadingLessons ? (
            <MiniAppSkeletonList />
          ) : (
            <div className="tg-lessons">
              {dayLessons.length ? (
                dayLessons.map((lesson) => (
                  <LessonCard
                    key={lesson.id}
                    lesson={lesson}
                    canManage={canManage}
                    onViewHomework={setViewingLesson}
                    onAddHomework={(target) =>
                      setEditorState({
                        open: true,
                        initialData: {
                          lessonId: target.id,
                          lessonDate: target.date,
                          subject: target.subject,
                          subgroup: target.subgroup,
                          isPersonal: !canManage,
                        },
                      })
                    }
                    onEditHomework={(target) =>
                      setEditorState({
                        open: true,
                        initialData: target.homework
                          ? {
                              id: target.homework.id,
                              lessonId: target.id,
                              lessonDate: target.date,
                              subject: target.subject,
                              subgroup: target.homework.subgroup,
                              description: target.homework.description,
                              dueDate: target.homework.dueDate,
                              isPersonal: target.homework.isPersonal,
                            }
                          : null,
                      })
                    }
                    onEditPair={
                      canManage
                        ? (target) => {
                            const matched =
                              apiPairs.find((p) => p.id === target.id) ?? null;
                            setPairEditorState({
                              open: true,
                              initialPair: matched,
                            });
                          }
                        : undefined
                    }
                  />
                ))
              ) : (
                <div className="tg-empty">
                  <p>На этот день занятий не запланировано</p>
                </div>
              )}
            </div>
          )}

          {!loadingLessons && unboundHomeworks.length ? (
            <section className="tg-lessons" aria-label="Задания без пары" style={{ marginTop: 16 }}>
              <h2>Без привязки к паре</h2>
              {unboundHomeworks.map((homework) => (
                <article key={homework.id} className="lesson-card">
                  <div className="lesson-main" style={{ gridColumn: "1 / -1" }}>
                    <h3>{homework.title}</h3>
                    <div className="homework-badge-row">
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
                    <p>{homework.description}</p>
                    {homework.status === "rejected" && homework.moderation_comment ? (
                      <p className="homework-rejection-note">
                        Причина: {homework.moderation_comment}
                      </p>
                    ) : null}
                    {canManage && homework.status === "pending_approval" ? (
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setModeratingHomework(homework)}
                        >
                          Проверить
                        </button>
                      </div>
                    ) : null}
                  </div>
                </article>
              ))}
            </section>
          ) : null}
        </section>
      </main>

      {viewingLesson?.homework ? (
        <HomeworkView
          data={homeworkViewData(viewingLesson)}
          onClose={() => setViewingLesson(null)}
        />
      ) : null}

      <HomeworkEditor
        open={editorState.open}
        lessons={realLessons}
        initialData={editorState.initialData}
        lockPersonal={!canManage}
        onClose={() => setEditorState({ open: false, initialData: null })}
        onSave={handleSaveHomework}
        onDelete={handleDeleteHomework}
        onParse={api.parseHomework}
      />

      <SchedulePairEditor
        open={pairEditorState.open}
        initialDay={selectedDay.dayName}
        initialPair={pairEditorState.initialPair}
        groupId={groupId}
        onClose={() => setPairEditorState({ open: false, initialPair: null })}
        onSave={handleSavePair}
        onDelete={handleDeletePair}
      />

      <HomeworkModerationModal
        open={Boolean(moderatingHomework)}
        homework={moderatingHomework}
        onClose={() => setModeratingHomework(null)}
        onModerate={handleModerateHomework}
      />
    </div>
  );
}
