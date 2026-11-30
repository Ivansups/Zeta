"use client";

import { Check, Copy, Link2, RefreshCw, UserRound } from "lucide-react";
import type { Subgroup } from "@/lib/types";

export type Invitation = {
  subgroup: Subgroup;
  /** Web link, filled only right after creation: the raw token is never stored. */
  link: string | null;
  /** Telegram deep link for the same token, when the bot username is known. */
  botLink?: string | null;
  id?: string;
  /** ISO date of the invite expiry, present while an active invite exists. */
  expiresAt?: string | null;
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

export function InviteCard({
  invitation,
  onCreate,
  onCopy,
  onRevoke,
}: {
  invitation: Invitation;
  onCreate: (subgroup: Subgroup) => void;
  onCopy: (subgroup: Subgroup, link: string) => void;
  onRevoke: (subgroup: Subgroup) => void;
}): React.JSX.Element {
  const { subgroup, link, botLink, expiresAt } = invitation;
  const primaryLink = botLink ?? link;
  const hasActiveInvite = Boolean(link || expiresAt);

  return (
    <article className="invite-card">
      <div className="invite-card-header">
        <span className="invite-card-icon" aria-hidden="true">
          <UserRound size={20} strokeWidth={1.75} />
        </span>
        <div>
          <h2>Подгруппа {subgroup}</h2>
          <p>Многоразовая ссылка для студентов подгруппы</p>
        </div>
      </div>

      {primaryLink ? (
        <div style={{ marginTop: "16px" }}>
          <label className="sr-only" htmlFor={`invite-${subgroup}`}>
            Ссылка для подгруппы {subgroup}
          </label>
          <p className="invite-expiry-note" style={{ marginBottom: "6px" }}>
            {botLink ? "Ссылка для Telegram" : "Ссылка для студентов"}
          </p>
          <div className="invite-input-row">
            <input id={`invite-${subgroup}`} readOnly value={primaryLink} />
            <button
              className="invite-input-copy-btn"
              type="button"
              aria-label={`Копировать ссылку для подгруппы ${subgroup}`}
              title="Копировать ссылку"
              onClick={() => onCopy(subgroup, primaryLink)}
            >
              <Copy size={17} aria-hidden="true" />
            </button>
          </div>
          {botLink && link ? (
            <button
              className="text-button"
              type="button"
              style={{ marginTop: "6px" }}
              onClick={() => onCopy(subgroup, link)}
            >
              Скопировать веб-ссылку
            </button>
          ) : null}
          {expiresAt ? (
            <p className="invite-expiry-note">Действует до {formatExpiry(expiresAt)}</p>
          ) : null}
          <div className="invite-meta-row">
            <span className="invite-active-badge">
              <Check size={15} aria-hidden="true" />
              Ссылка активна
            </span>
            <button
              className="invite-revoke-btn"
              type="button"
              onClick={() => onRevoke(subgroup)}
            >
              <RefreshCw size={15} aria-hidden="true" />
              Отозвать ссылку для подгруппы {subgroup}
            </button>
          </div>
        </div>
      ) : hasActiveInvite ? (
        <div style={{ marginTop: "16px" }}>
          <p className="invite-expiry-note">
            Ссылка активна, действует до {expiresAt ? formatExpiry(expiresAt) : "—"}.
            Скопировать её заново нельзя — создайте новую.
          </p>
          <div className="invite-meta-row">
            <button
              className="button button-primary"
              type="button"
              onClick={() => onCreate(subgroup)}
            >
              <Link2 size={16} aria-hidden="true" />
              Создать новую ссылку для подгруппы {subgroup}
            </button>
            <button
              className="invite-revoke-btn"
              type="button"
              onClick={() => onRevoke(subgroup)}
            >
              <RefreshCw size={15} aria-hidden="true" />
              Отозвать ссылку для подгруппы {subgroup}
            </button>
          </div>
        </div>
      ) : (
        <button
          className="button button-primary"
          style={{ width: "100%", marginTop: "20px" }}
          type="button"
          onClick={() => onCreate(subgroup)}
        >
          <Link2 size={16} aria-hidden="true" />
          Создать ссылку для подгруппы {subgroup}
        </button>
      )}
    </article>
  );
}
