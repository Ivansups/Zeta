"use client";

import { Copy, Link2, RefreshCw, UserRound } from "lucide-react";
import { useId, useState } from "react";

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

type LinkTab = {
  id: string;
  label: string;
  url: string;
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

function buildLinkTabs(invitation: InvitationLink): LinkTab[] {
  const tabs: LinkTab[] = [];
  if (invitation.botLink) {
    tabs.push({ id: "telegram", label: "Telegram-ссылка", url: invitation.botLink });
  }
  if (invitation.link) {
    tabs.push({ id: "web", label: "Ссылка для браузера", url: invitation.link });
  }
  if (invitation.miniAppLink) {
    tabs.push({ id: "mini-app", label: "Mini App", url: invitation.miniAppLink });
  }
  return tabs;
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
  const { expiresAt } = invitation;
  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  const tabs = buildLinkTabs(invitation);
  const activeTab = tabs.find((tab) => tab.id === selectedTabId) ?? tabs[0];
  const hasActiveInvite = Boolean(invitation.link || expiresAt);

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

      {activeTab ? (
        <div style={{ marginTop: "16px" }}>
          {expiresAt ? (
            <p className="invite-status">
              <span className="invite-status-dot" aria-hidden="true" />
              Ссылка активна · до {formatExpiry(expiresAt)}
            </p>
          ) : null}
          {tabs.length > 1 ? (
            <div className="invite-link-tabs" role="tablist" aria-label="Тип ссылки">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  className="invite-link-tab"
                  type="button"
                  role="tab"
                  aria-selected={tab.id === activeTab.id}
                  onClick={() => setSelectedTabId(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : null}
          <label className="sr-only" htmlFor={inputId}>
            {linkLabel}
          </label>
          <div className="invite-input-row">
            <input id={inputId} readOnly value={activeTab.url} />
            <button
              className="invite-input-copy-btn"
              type="button"
              aria-label={copyLabel}
              title="Копировать ссылку"
              onClick={() => onCopy(activeTab.url)}
            >
              <Copy size={17} aria-hidden="true" />
            </button>
          </div>
          <div className="invite-meta-row">
            <button className="invite-revoke-btn" type="button" onClick={onRevoke}>
              <RefreshCw size={15} aria-hidden="true" />
              {revokeLabel}
            </button>
          </div>
        </div>
      ) : hasActiveInvite ? (
        <div style={{ marginTop: "16px" }}>
          <p className="invite-status">
            <span className="invite-status-dot" aria-hidden="true" />
            Ссылка активна · до {expiresAt ? formatExpiry(expiresAt) : "—"}
          </p>
          <p className="invite-expiry-note">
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
