"use client";

import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Send,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TouchEvent } from "react";

import { api, type ApiHomework, type ApiSchedulePair } from "@/lib/api";
import { formatDeadline } from "@/lib/dates";
import { getTelegramWebApp } from "@/lib/telegram-web-app";
import { WEEK_DAYS, addDays, formatDayCaption, shortDayName } from "@/lib/week";
import type { Lesson, Subgroup } from "@/lib/types";

import { HomeworkView, type HomeworkViewData } from "./homework-view";
import { LessonCard } from "./lesson-card";

type MiniAppStatus = "authenticating" | "ready" | "error";

type TelegramWebAppAuthResponse = {
  access_token: string;
  user: {
    display_name?: string | null;
    group_id?: string | null;
    subgroup_number?: number | null;
  };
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

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function buildMiniAppDays(reference: Date) {
  const monday = addDays(reference, -((reference.getDay() + 6) % 7));
  return WEEK_DAYS.map((dayName, index) => {
    const date = addDays(monday, index);
    return {
      isoDate: isoDate(date),
      weekday: shortDayName(date),
      dayName,
      date: date.getDate(),
      label: `${dayName}, ${formatDayCaption(date)}`,
      active: isoDate(reference) === isoDate(date),
    };
  });
}

const miniAppDays = buildMiniAppDays(new Date());

const DEFAULT_DAY_INDEX = Math.max(
  0,
  miniAppDays.findIndex((day) => day.active),
);

function isApprovedGroupHomework(hw: ApiHomework): boolean {
  return !hw.is_personal && (!hw.status || hw.status === "approved");
}

function mapApiPairToLesson(pair: ApiSchedulePair, homeworks: ApiHomework[]): Lesson {
  // Never guess by subject: a task without a pair is shown separately.
  const matchingHw = homeworks.find(
    (hw) => isApprovedGroupHomework(hw) && hw.schedule_pair_id === pair.id,
  );

  const kindMap: Record<string, "Лекция" | "Практика" | "Лабораторная"> = {
    "лек": "Лекция",
    "прак": "Практика",
    "лаб": "Лабораторная",
  };

  const kind = (pair.lesson_type && kindMap[pair.lesson_type.toLowerCase()]) || "Практика";

  const accentMap: Record<number, "blue" | "green" | "coral" | "violet"> = {
    1: "blue",
    2: "green",
    3: "coral",
    4: "violet",
  };

  return {
    id: pair.id,
    date: "",
    dayLabel: `${pair.day_of_week}`,
    time: pair.start_time.slice(0, 5),
    endTime: pair.end_time.slice(0, 5),
    subject: pair.subject,
    teacher: [pair.teacher_title, pair.teacher].filter(Boolean).join(" ") || "Преподаватель",
    location: pair.room ? `ауд. ${pair.room}` : pair.is_online ? "Онлайн" : "Корпус 1",
    kind,
    subgroup: (pair.subgroup as Subgroup) || "all",
    accent: accentMap[pair.pair_number] || "blue",
    homework: matchingHw
      ? {
          id: matchingHw.id,
          description: matchingHw.description,
          dueDate: matchingHw.deadline ? matchingHw.deadline.slice(0, 10) : "",
          subgroup: (matchingHw.subgroup as Subgroup) || "all",
        }
      : undefined,
  };
}

export function TelegramMiniApp(): React.JSX.Element {
  const [status, setStatus] = useState<MiniAppStatus>("authenticating");
  const [userName, setUserName] = useState("Студент");
  const [errorMessage, setErrorMessage] = useState("");
  const [initData, setInitData] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState("");
  const [dayIndex, setDayIndex] = useState(DEFAULT_DAY_INDEX);
  const [realLessons, setRealLessons] = useState<Lesson[]>([]);
  const [unboundHomeworks, setUnboundHomeworks] = useState<ApiHomework[]>([]);
  const [loadError, setLoadError] = useState("");
  const [viewingLesson, setViewingLesson] = useState<Lesson | null>(null);
  const touchStartX = useRef<number | null>(null);

  const loadLessons = useCallback(
    async (groupId?: string | null, subgroup?: number | null): Promise<void> => {
      setLoadError("");
      try {
        const [pairs, homeworks] = await Promise.all([
          api.getWeekSchedule({
            group_id: groupId || undefined,
            subgroup: subgroup || undefined,
          }),
          api.getHomeworks({
            group_id: groupId || undefined,
            subgroup: subgroup || undefined,
          }),
        ]);
        const pairIds = new Set(pairs.map((pair) => pair.id));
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

        setRealLessons(pairs.map((p) => mapApiPairToLesson(p, homeworks)));
        setUnboundHomeworks(homeworks.filter((hw) => !boundIds.has(hw.id)));
      } catch {
        setLoadError("Не удалось загрузить расписание. Потяните экран вниз, чтобы повторить.");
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
        setUserName(data.user?.display_name || "Студент");
        setStatus("ready");

        if (inviteFailedMessage) {
          setInviteNotice(`Приглашение не применено: ${inviteFailedMessage}`);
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

  /** Reuse a still-valid cookie session when Telegram sends no initData. */
  const restoreSession = useCallback(async (): Promise<boolean> => {
    const me = await api.getMe();
    if (!me) {
      return false;
    }
    setUserName(me.display_name || "Студент");
    setStatus("ready");
    await loadLessons(me.group_id, me.subgroup_number);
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

      // The SDK is loaded on every route and reports `platform: "unknown"`
      // when the page was not opened from Telegram.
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

  const selectedDay = miniAppDays[dayIndex];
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

  function moveDay(delta: number): void {
    setDayIndex((current) =>
      Math.min(miniAppDays.length - 1, Math.max(0, current + delta)),
    );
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

  if (status !== "ready") {
    return (
      <div className="tg-app tg-app-status">
        <div className="tg-app-brand">
          <span className="brand-mark" aria-hidden="true">
            <Send size={18} />
          </span>
          <span>Zeta</span>
        </div>

        {status === "authenticating" ? (
          <div className="tg-state" role="status">
            <LoaderCircle className="spin" size={28} />
            <p>Проверяем данные Telegram и настраиваем профиль.</p>
          </div>
        ) : (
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
        )}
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
                disabled={dayIndex === 0}
                onClick={() => moveDay(-1)}
              >
                <ChevronLeft size={18} strokeWidth={1.8} />
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="Следующий день"
                disabled={dayIndex === miniAppDays.length - 1}
                onClick={() => moveDay(1)}
              >
                <ChevronRight size={18} strokeWidth={1.8} />
              </button>
            </div>
          </header>

          {loadError ? (
            <div className="tg-empty-state" role="alert">
              <p>{loadError}</p>
            </div>
          ) : null}

          <div className="cards-stack">
            {dayLessons.length ? (
              dayLessons.map((lesson) => (
                <LessonCard
                  key={lesson.id}
                  lesson={lesson}
                  onViewHomework={setViewingLesson}
                />
              ))
            ) : (
              <div className="tg-empty-state">
                <p>На этот день занятий не запланировано</p>
              </div>
            )}
          </div>

          {unboundHomeworks.length ? (
            <section className="cards-stack" aria-label="Задания без пары">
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
    </div>
  );
}
