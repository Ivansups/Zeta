"use client";

import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  LoaderCircle,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { api, type ApiInvitePreview, type ApiUser } from "@/lib/api";

type Status = "loading" | "ready" | "joining" | "success" | "error";

const ROLE_LABELS: Record<string, string> = {
  student: "студент",
  helper: "помощник",
  curator: "куратор",
  elder: "староста",
};

function formatExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export default function InvitePage(): React.JSX.Element {
  const params = useParams();
  const router = useRouter();
  const rawToken = typeof params?.token === "string" ? params.token : "";
  const token = rawToken.replace(/^invite_/, "").trim();

  const [status, setStatus] = useState<Status>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [joinError, setJoinError] = useState("");
  const [preview, setPreview] = useState<ApiInvitePreview | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState<ApiUser | null>(null);

  const isOwnGroupElder =
    isAuthenticated &&
    user?.role === "elder" &&
    Boolean(preview?.group_name) &&
    user.group_name === preview?.group_name;

  const redirectTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadPreview(): Promise<void> {
      if (!token) {
        setStatus("error");
        setErrorMessage("Ссылка-приглашение не содержит токена.");
        return;
      }

      try {
        const [invite, me] = await Promise.all([
          api.previewInvite(token),
          api.getMe(),
        ]);
        if (cancelled) return;
        setPreview(invite);
        setUser(me);
        setIsAuthenticated(Boolean(me));
        setStatus("ready");
      } catch (err: unknown) {
        if (cancelled) return;
        setStatus("error");
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Не удалось проверить приглашение.",
        );
      }
    }

    void loadPreview();

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleJoin(): Promise<void> {
    if (status === "joining" || !token) return;
    setStatus("joining");
    setJoinError("");
    try {
      const updated = await api.joinGroup(token);
      setUser(updated);
      setStatus("success");
      redirectTimerRef.current = setTimeout(() => {
        router.push("/");
      }, 1200);
    } catch (err: unknown) {
      setStatus("ready");
      setJoinError(
        err instanceof Error
          ? err.message
          : "Не удалось вступить в группу по этому приглашению.",
      );
    }
  }

  return (
    <main className="login-page">
      <div className="login-surface" style={{ textAlign: "center" }}>
        <div
          className="invite-badge"
          role="status"
          style={{ justifyContent: "center", marginBottom: "20px" }}
        >
          <KeyRound size={16} aria-hidden="true" />
          <span>Приглашение в группу Zeta</span>
        </div>

        {status === "loading" ? (
          <div className="authenticating-status" role="status" aria-live="polite">
            <LoaderCircle className="spin" size={32} aria-hidden="true" />
            <h2>
              {status === "loading"
                ? "Проверяем приглашение..."
                : "Вступаем в группу..."}
            </h2>
            <p className="login-copy">
              {status === "loading"
                ? "Смотрим, какая группа и роль указаны в ссылке."
                : "Применяем настройки учебной группы..."}
            </p>
          </div>
        ) : null}

        {(status === "ready" || status === "joining") && preview ? (
          <>
            <div className="login-icon">
              <UserPlus size={28} aria-hidden="true" />
            </div>
            <h2>{preview.group_name ?? "Учебная группа"}</h2>
            <p className="login-copy">
              {preview.subgroup_number
                ? `Подгруппа ${preview.subgroup_number}`
                : "Без подгруппы"}
              {" · "}
              роль: {ROLE_LABELS[preview.role] ?? preview.role}
            </p>
            <p className="login-copy" style={{ marginTop: "8px" }}>
              Ссылка действует до {formatExpiry(preview.expires_at)}
            </p>

            {joinError ? (
              <div
                className="login-error-banner"
                role="alert"
                style={{ marginTop: "16px", textAlign: "left" }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <AlertCircle size={20} aria-hidden="true" />
                  <span>{joinError}</span>
                </div>
              </div>
            ) : null}

            {isOwnGroupElder ? (
              <>
                <div
                  className="invite-badge"
                  role="status"
                  style={{
                    justifyContent: "center",
                    marginTop: "24px",
                    padding: "12px",
                  }}
                >
                  <span>
                    Вы уже староста этой группы. Это ваша ссылка для студентов.
                  </span>
                </div>
                <Link
                  className="button button-primary login-button"
                  href="/"
                  style={{ marginTop: "16px", width: "100%" }}
                >
                  В панель управления
                </Link>
              </>
            ) : isAuthenticated ? (
              <button
                className="button button-primary login-button"
                type="button"
                disabled={status === "joining"}
                aria-busy={status === "joining"}
                style={{ marginTop: "24px", width: "100%" }}
                onClick={() => void handleJoin()}
              >
                {status === "joining"
                  ? "Вступаем в группу..."
                  : "Присоединиться к группе"}
              </button>
            ) : (
              <Link
                className="button button-primary login-button"
                href={`/login?invite=${encodeURIComponent(token)}`}
                style={{ marginTop: "24px", width: "100%" }}
              >
                Войти и присоединиться
              </Link>
            )}

            {isOwnGroupElder ? null : (
              <p className="login-copy" style={{ marginTop: "12px" }}>
                Если вы уже состоите в другой группе, сначала выйдите из неё.
              </p>
            )}
          </>
        ) : null}

        {status === "success" ? (
          <div className="confirmed-status" role="status">
            <CheckCircle2
              size={36}
              color="var(--accent-green, #10b981)"
              aria-hidden="true"
            />
            <h2>Вы успешно вступили в группу!</h2>
            <p className="login-copy">
              {user?.group_name ? `Группа: «${user.group_name}»` : ""}
              {user?.subgroup_number
                ? ` (подгруппа ${user.subgroup_number})`
                : ""}
            </p>
            <p className="login-copy" style={{ marginTop: "8px" }}>
              Перенаправляем в расписание...
            </p>
          </div>
        ) : null}

        {status === "error" ? (
          <div
            className="login-error-banner"
            role="alert"
            style={{ flexDirection: "column", gap: "12px", alignItems: "center" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <AlertCircle size={20} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
            <div style={{ display: "flex", gap: "10px", marginTop: "12px" }}>
              <Link className="button button-primary" href="/">
                На главную
              </Link>
              <Link className="button button-secondary" href="/login">
                Войти заново
              </Link>
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
}
