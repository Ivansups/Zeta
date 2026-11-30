import { render } from "@testing-library/react";

import RootLayout from "./layout";

// `next/script` with `beforeInteractive` is injected into the document head by
// the framework, so it never lands in the rendered tree. Stub it to assert the
// wiring: which script and which strategy the layout asks for.
jest.mock("next/script", () => ({
  __esModule: true,
  default: ({ src, strategy }: { src: string; strategy?: string }) => (
    <script data-src={src} data-strategy={strategy} />
  ),
}));

describe("RootLayout", () => {
  it("loads the Telegram Mini App SDK before hydration", () => {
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
