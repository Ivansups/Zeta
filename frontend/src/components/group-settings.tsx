"use client";

import { ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api, type ApiUser } from "@/lib/api";

const ROLE_LABELS: Record<string, string> = {
  elder: "Староста",
  helper: "Зам старосты",
  curator: "Куратор",
  student: "Студент",
  admin: "Администратор",
};

export function GroupSettings(): React.JSX.Element | null {
  const { showToast } = useToast();
  const [user, setUser] = useState<ApiUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requireModeration, setRequireModeration] = useState<boolean>(true);
  const [updatingModeration, setUpdatingModeration] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api.getMe().then((remote) => {
      if (!cancelled) {
        setUser(remote);
        if (remote?.group_require_homework_moderation !== undefined) {
          setRequireModeration(remote.group_require_homework_moderation);
        }
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleToggleModeration(): Promise<void> {
    if (!user?.group_id || updatingModeration) return;
    const nextVal = !requireModeration;
    setUpdatingModeration(true);
    try {
      await api.updateGroupSettings(user.group_id, {
        require_homework_moderation: nextVal,
      });
      setRequireModeration(nextVal);
      showToast(
        nextVal
          ? "Модерация заданий от студентов включена"
          : "Модерация заданий от студентов отключена",
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Не удалось изменить настройки модерации";
      showToast(message);
    } finally {
      setUpdatingModeration(false);
    }
  }

  async function handleLeave(): Promise<void> {
    setIsLeaving(true);
    setError(null);
    try {
      const updated = await api.leaveGroup();
      setUser(updated);
      setShowConfirm(false);
      showToast("Вы успешно покинули группу");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("user-updated"));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Не удалось покинуть группу";
      setError(message);
      showToast(message);
    } finally {
      setIsLeaving(false);
    }
  }

  if (loading) {
    return null;
  }

  const roleText = user?.role ? ROLE_LABELS[user.role] ?? user.role : "";
  const subgroupText = user?.subgroup_number ? `Подгруппа ${user.subgroup_number}` : null;
  const subtitle = [roleText, subgroupText].filter(Boolean).join(" · ");

  return (
    <div className="settings-group">
      {user?.group_id ? (
        <>
          <div className="settings-row static-row">
            <span className="settings-icon">
              <Users size={18} strokeWidth={1.75} />
            </span>
            <span>
              <strong>{user.group_name || "Учебная группа"}</strong>
              <small>{subtitle || "Участник группы"}</small>
            </span>
            <button
              className="button button-secondary"
              type="button"
              style={{ color: "var(--danger)" }}
              onClick={() => {
                setError(null);
                setShowConfirm(true);
              }}
            >
              Покинуть группу
            </button>
          </div>
          {user.role && ["elder", "helper", "admin"].includes(user.role) ? (
            <div className="settings-row static-row">
              <span className="settings-icon">
                <ShieldCheck size={18} strokeWidth={1.75} />
              </span>
              <span>
                <label
                  htmlFor="group-homework-moderation-toggle"
                  style={{ fontWeight: 600, display: "block", cursor: "pointer" }}
                >
                  Модерация заданий от студентов
                </label>
                <small>
                  Если выключено, студенты могут предлагать или публиковать задания без модерации
                </small>
              </span>
              <button
                id="group-homework-moderation-toggle"
                type="button"
                role="switch"
                aria-checked={requireModeration}
                aria-label="Модерация заданий от студентов"
                className={`toggle${requireModeration ? " is-active" : ""}`}
                disabled={updatingModeration}
                onClick={handleToggleModeration}
              >
                <span />
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="settings-row static-row">
          <span className="settings-icon">
            <Users size={18} strokeWidth={1.75} />
          </span>
          <span>
            <strong>Вы не состоите в учебной группе</strong>
            <small>Присоединитесь по ссылке от старосты или создайте новую группу</small>
          </span>
          <Link href="/admin" className="button button-secondary">
            Создать группу
          </Link>
        </div>
      )}

      <Modal
        open={showConfirm}
        onClose={() => setShowConfirm(false)}
        title="Покинуть группу"
        footer={
          <div className="modal-actions-row">
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setShowConfirm(false)}
              disabled={isLeaving}
            >
              Отмена
            </button>
            <button
              className="button button-danger"
              type="button"
              onClick={handleLeave}
              disabled={isLeaving}
            >
              {isLeaving ? "Выход..." : "Покинуть группу"}
            </button>
          </div>
        }
      >
        <p style={{ color: "var(--muted)", fontSize: 14 }}>
          Вы уверены, что хотите покинуть группу «{user?.group_name || "текущую группу"}»?
        </p>
        {error ? (
          <p className="form-error" role="alert" style={{ color: "var(--danger)", marginTop: 12, fontSize: 13 }}>
            {error}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
