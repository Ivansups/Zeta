"use client";

import {
  BookOpen,
  CalendarDays,
  GraduationCap,
  LayoutDashboard,
  LogIn,
  Settings,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { ToastProvider } from "@/components/ui/toast";
import { api, type ApiUser } from "@/lib/api";
import { currentSemesterLabel, currentStudyWeek } from "@/lib/week";

export type ShellUser = {
  name: string;
  role: string;
  group: string;
  badge: string;
  initials?: string;
};

type AppShellProps = {
  active: "schedule" | "homework" | "admin" | "settings";
  children: ReactNode;
  user?: ShellUser | null;
};

const navigation = [
  { id: "schedule", href: "/", label: "Расписание", icon: CalendarDays },
  { id: "homework", href: "/homework", label: "Задания", icon: BookOpen },
  { id: "admin", href: "/admin", label: "Управление", icon: ShieldCheck },
  { id: "settings", href: "/settings", label: "Настройки", icon: Settings },
] as const;

const ROLE_LABELS: Record<string, string> = {
  admin: "Админ",
  elder: "Староста",
  helper: "Зам старосты",
  curator: "Куратор",
  student: "Студент",
};

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function toShellUser(user: ApiUser): ShellUser {
  const name = user.display_name || user.username || "Пользователь";
  const role = ROLE_LABELS[user.role] ?? user.role;
  const groupName = user.group_name?.trim() ?? "";
  const subgroup = user.subgroup_number
    ? `Подгруппа ${user.subgroup_number}`
    : "";
  const status = subgroup || role;
  return {
    name,
    role,
    group: groupName || subgroup,
    badge: groupName ? `${groupName} · ${status}` : status,
    initials: initialsOf(name),
  };
}

export function AppShell({ active, children, user }: AppShellProps): React.JSX.Element {
  const [currentUser, setCurrentUser] = useState<ShellUser | null | undefined>(user);
  const semester = currentSemesterLabel(new Date());
  const week = currentStudyWeek(new Date());

  useEffect(() => {
    if (user !== undefined) {
      return;
    }
    let cancelled = false;

    function fetchUser(): void {
      void api.getMe().then((remote) => {
        if (!cancelled) {
          setCurrentUser(remote ? toShellUser(remote) : null);
        }
      });
    }

    fetchUser();

    function handleUserUpdated(): void {
      fetchUser();
    }

    window.addEventListener("user-updated", handleUserUpdated);

    return () => {
      cancelled = true;
      window.removeEventListener("user-updated", handleUserUpdated);
    };
  }, [user]);

  const isLoadingUser = user === undefined && currentUser === undefined;
  const displayedUser = user !== undefined ? user : currentUser;
  const avatarLabel = displayedUser
    ? displayedUser.initials || displayedUser.name.slice(0, 2).toUpperCase()
    : "";

  return (
    <ToastProvider>
      <div className="app-frame">
        <aside className="sidebar" aria-label="Основная навигация">
          <Link className="brand" href="/" aria-label="Zeta — главная">
            <span className="brand-mark" aria-hidden="true">
              <GraduationCap size={21} strokeWidth={2.2} />
            </span>
            <span>Zeta</span>
          </Link>

          <nav className="sidebar-nav">
            <p className="nav-label">Пространство</p>
            {navigation.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === active;
              return (
                <Link
                  key={item.id}
                  className={`nav-item${isActive ? " is-active" : ""}`}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon size={19} strokeWidth={1.9} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="sidebar-spacer" />
          <div className="semester-card">
            <LayoutDashboard size={18} aria-hidden="true" />
            <div>
              <strong>{semester}</strong>
              <span>{week} учебная неделя</span>
            </div>
          </div>

          {displayedUser ? (
            <Link
              className="profile-row"
              href="/settings"
              aria-label="Профиль и настройки"
            >
              <span className="avatar avatar-blue">{avatarLabel}</span>
              <div>
                <strong>{displayedUser.name}</strong>
                <span className="profile-badge">{displayedUser.badge}</span>
              </div>
            </Link>
          ) : isLoadingUser ? (
            <div
              className="profile-row profile-skeleton"
              role="status"
              aria-label="Загружаем профиль"
            >
              <span className="avatar avatar-skeleton" aria-hidden="true" />
              <div>
                <span className="skeleton-bar" />
                <span className="skeleton-bar skeleton-bar-short" />
              </div>
            </div>
          ) : (
            <div className="sidebar-login-prompt">
              <Link className="sidebar-login-btn" href="/login">
                <LogIn size={18} strokeWidth={2} />
                <span>Войти через Telegram</span>
              </Link>
            </div>
          )}
        </aside>

        <main className="app-content">{children}</main>

        {displayedUser ? (
          <Link
            className="mobile-profile"
            href="/settings"
            aria-label="Открыть настройки"
          >
            <span className="avatar avatar-blue">{avatarLabel}</span>
          </Link>
        ) : null}

        <nav className="mobile-nav" aria-label="Мобильная навигация">
          {navigation.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === active;
            return (
              <Link
                key={item.id}
                className={isActive ? "is-active" : ""}
                href={item.href}
                aria-label={item.label}
                aria-current={isActive ? "page" : undefined}
              >
                <Icon size={21} strokeWidth={1.9} />
                <span>{item.label}</span>
              </Link>
            );
          })}
          {displayedUser === null ? (
            <Link
              className="mobile-login-link"
              href="/login"
              aria-label="Войти через Telegram"
            >
              <LogIn size={21} strokeWidth={1.9} />
              <span>Вход</span>
            </Link>
          ) : null}
        </nav>
      </div>
    </ToastProvider>
  );
}
