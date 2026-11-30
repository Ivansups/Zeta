import { render } from "@testing-library/react";

import RootLayout from "./layout";

// `next/script` renders nothing in jsdom: Next collects `beforeInteractive`
// scripts into `self.__next_s` and app-bootstrap adds them to the head before
// hydration. Stub it to assert the wiring: which script and which strategy.
jest.mock("next/script", () => ({
  __esModule: true,
  default: ({ src, strategy }: { src: string; strategy?: string }) => (
    <script data-src={src} data-strategy={strategy} />
  ),
}));

describe("RootLayout", () => {
  it("requests the Telegram Mini App SDK as a beforeInteractive script", () => {
    render(
      <RootLayout>
        <div />
      </RootLayout>,
    );

    const sdk = document.querySelector(
      'script[data-src="https://telegram.org/js/telegram-web-app.js"]',
    );

    expect(sdk).not.toBeNull();
    expect(sdk).toHaveAttribute("data-strategy", "beforeInteractive");
  });
});
