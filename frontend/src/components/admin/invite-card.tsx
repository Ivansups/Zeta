"use client";

import { Check, Copy, Link2, RefreshCw, UserRound } from "lucide-react";
import { useId } from "react";

export type InvitationLink = {
  /** Web link, filled only right after creation: the raw token is never stored. */
  link: string | null;
  /** Telegram deep link for the same token, when the bot username is known. */
  botLink?: string | null;
  /** Direct Mini App deep link, when the app short name is configured. */
  miniAppLink?: string | null;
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
  title,
  description,
  invitation,
  linkLabel,
  copyLabel,
  createLabel,
  revokeLabel,
  onCreate,
  onCopy,
  onRevoke,
}: {
  title: string;
  description: string;
  invitation: InvitationLink;
  linkLabel: string;
  copyLabel: string;
  createLabel: string;
  revokeLabel: string;
  onCreate: () => void;
  onCopy: (link: string) => void;
  onRevoke: () => void;
}): React.JSX.Element {
  const inputId = useId();
  const { link, botLink, miniAppLink, expiresAt } = invitation;
  const primaryLink = botLink ?? link;
  const hasActiveInvite = Boolean(link || expiresAt);

  return (
    <article className="invite-card">
      <div className="invite-card-header">
        <span className="invite-card-icon" aria-hidden="true">
          <UserRound size={20} strokeWidth={1.75} />
        </span>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </div>

      {primaryLink ? (
        <div style={{ marginTop: "16px" }}>
          <label className="sr-only" htmlFor={inputId}>
            {linkLabel}
          </label>
          <p className="invite-expiry-note" style={{ marginBottom: "6px" }}>
            {botLink ? "Ссылка для Telegram" : "Ссылка для студентов"}
          </p>
          <div className="invite-input-row">
            <input id={inputId} readOnly value={primaryLink} />
            <button
              className="invite-input-copy-btn"
              type="button"
              aria-label={copyLabel}
              title="Копировать ссылку"
              onClick={() => onCopy(primaryLink)}
            >
              <Copy size={17} aria-hidden="true" />
            </button>
          </div>
          {botLink && link ? (
            <div
              style={{
                display: "flex",
                gap: "12px",
                flexWrap: "wrap",
                marginTop: "6px",
              }}
            >
              <button
                className="text-button"
                type="button"
                aria-label={`Скопировать веб-ссылку для: ${title}`}
                onClick={() => onCopy(link)}
              >
                Скопировать веб-ссылку
              </button>
              {miniAppLink ? (
                <button
                  className="text-button"
                  type="button"
                  aria-label={`Скопировать ссылку Mini App для: ${title}`}
                  onClick={() => onCopy(miniAppLink)}
                >
                  Скопировать для Mini App
                </button>
              ) : null}
            </div>
          ) : null}
          {expiresAt ? (
            <p className="invite-expiry-note">Действует до {formatExpiry(expiresAt)}</p>
          ) : null}
          <div className="invite-meta-row">
            <span className="invite-active-badge">
              <Check size={15} aria-hidden="true" />
              Ссылка активна
            </span>
            <button className="invite-revoke-btn" type="button" onClick={onRevoke}>
              <RefreshCw size={15} aria-hidden="true" />
              {revokeLabel}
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
            <button className="button button-primary" type="button" onClick={onCreate}>
              <Link2 size={16} aria-hidden="true" />
              {createLabel}
            </button>
            <button className="invite-revoke-btn" type="button" onClick={onRevoke}>
              <RefreshCw size={15} aria-hidden="true" />
              {revokeLabel}
            </button>
          </div>
        </div>
      ) : (
        <button
          className="button button-primary"
          style={{ width: "100%", marginTop: "20px" }}
          type="button"
          onClick={onCreate}
        >
          <Link2 size={16} aria-hidden="true" />
          {createLabel}
        </button>
      )}
    </article>
  );
}
