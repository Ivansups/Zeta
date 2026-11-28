import { render, screen } from "@testing-library/react";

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
});
