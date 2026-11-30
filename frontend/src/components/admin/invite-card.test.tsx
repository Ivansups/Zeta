import { fireEvent, render, screen } from "@testing-library/react";

import { InviteCard } from "./invite-card";

const noop = (): void => {};

describe("InviteCard", () => {
  it("shows the expiry date of an active invite whose raw link is gone", () => {
    render(
      <InviteCard
        invitation={{ subgroup: 1, link: null, expiresAt: "2026-12-05T10:00:00Z" }}
        onCreate={noop}
        onCopy={noop}
        onRevoke={noop}
      />,
    );

    expect(screen.getByText(/действует до/i)).toHaveTextContent("5 декабря");
    expect(
      screen.getByRole("button", { name: /создать новую ссылку/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /отозвать/i }),
    ).toBeInTheDocument();
  });

  it("shows the fresh link with its expiry right after creation", () => {
    render(
      <InviteCard
        invitation={{
          subgroup: 2,
          link: "/invite/raw-token",
          expiresAt: "2026-12-05T10:00:00Z",
        }}
        onCreate={noop}
        onCopy={noop}
        onRevoke={noop}
      />,
    );

    expect(screen.getByDisplayValue("/invite/raw-token")).toBeInTheDocument();
    expect(screen.getByText(/действует до/i)).toHaveTextContent("5 декабря");
  });

  it("offers the Telegram deep link first and keeps the web link copyable", () => {
    const onCopy = jest.fn();
    const webLink = "https://zeta.example/invite/raw-token";
    const botLink = "https://t.me/zeta_bot?start=invite_raw-token";

    render(
      <InviteCard
        invitation={{
          subgroup: 2,
          link: webLink,
          botLink,
          expiresAt: "2026-12-05T10:00:00Z",
        }}
        onCreate={noop}
        onCopy={onCopy}
        onRevoke={noop}
      />,
    );

    expect(screen.getByDisplayValue(botLink)).toBeInTheDocument();
    expect(screen.getByText("Ссылка для Telegram")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Копировать ссылку для подгруппы 2" }),
    );
    expect(onCopy).toHaveBeenCalledWith(2, botLink);

    fireEvent.click(screen.getByRole("button", { name: "Скопировать веб-ссылку" }));
    expect(onCopy).toHaveBeenLastCalledWith(2, webLink);
  });
});
