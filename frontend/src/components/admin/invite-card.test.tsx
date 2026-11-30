import { fireEvent, render, screen } from "@testing-library/react";

import { InviteCard, type InvitationLink } from "./invite-card";

const noop = (): void => {};

const baseProps = {
  title: "Подгруппа 1",
  description: "Многоразовая ссылка для студентов подгруппы",
  linkLabel: "Ссылка для подгруппы 1",
  copyLabel: "Копировать ссылку для подгруппы 1",
  createLabel: "Создать ссылку для подгруппы 1",
  revokeLabel: "Отозвать ссылку для подгруппы 1",
  onCreate: noop,
  onCopy: noop,
  onRevoke: noop,
};

function renderCard(invitation: InvitationLink, onCopy = noop): void {
  render(
    <InviteCard {...baseProps} invitation={invitation} onCopy={onCopy} />,
  );
}

describe("InviteCard", () => {
  it("shows the expiry date of an active invite whose raw link is gone", () => {
    renderCard({ link: null, expiresAt: "2026-12-05T10:00:00Z" });

    expect(screen.getByText(/действует до/i)).toHaveTextContent("5 декабря");
    expect(
      screen.getByRole("button", { name: /создать ссылку/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /отозвать/i }),
    ).toBeInTheDocument();
  });

  it("shows the fresh link with its expiry right after creation", () => {
    renderCard({
      link: "/invite/raw-token",
      expiresAt: "2026-12-05T10:00:00Z",
    });

    expect(screen.getByDisplayValue("/invite/raw-token")).toBeInTheDocument();
    expect(screen.getByText(/действует до/i)).toHaveTextContent("5 декабря");
  });

  it("offers the Telegram deep link first and keeps the web link copyable", () => {
    const onCopy = jest.fn();
    const webLink = "https://zeta.example/invite/raw-token";
    const botLink = "https://t.me/zeta_bot?start=invite_raw-token";
    const miniAppLink =
      "https://t.me/zeta_bot/app?startapp=invite_raw-token";

    renderCard(
      {
        link: webLink,
        botLink,
        miniAppLink,
        expiresAt: "2026-12-05T10:00:00Z",
      },
      onCopy,
    );

    expect(screen.getByDisplayValue(botLink)).toBeInTheDocument();
    expect(screen.getByText("Ссылка для Telegram")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Копировать ссылку для подгруппы 1" }),
    );
    expect(onCopy).toHaveBeenCalledWith(botLink);

    fireEvent.click(screen.getByRole("button", { name: "Скопировать веб-ссылку" }));
    expect(onCopy).toHaveBeenLastCalledWith(webLink);

    fireEvent.click(
      screen.getByRole("button", { name: "Скопировать для Mini App" }),
    );
    expect(onCopy).toHaveBeenLastCalledWith(miniAppLink);
  });
});
