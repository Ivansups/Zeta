import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { Modal } from "./modal";

describe("Modal", () => {
  const onClose = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders the title and exposes a dialog with a scrollable body", () => {
    render(
      <Modal open onClose={onClose} eyebrow="Конструктор" title="Новая пара">
        <p>form content</p>
      </Modal>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText("Новая пара")).toBeInTheDocument();
    expect(screen.getByText("form content")).toBeInTheDocument();
    expect(dialog.querySelector(".modal-sheet")).not.toBeNull();
    expect(dialog.querySelector(".modal-body")).not.toBeNull();
  });

  it("renders a footer outside the scrollable body", () => {
    render(
      <Modal
        open
        onClose={onClose}
        title="Новая пара"
        footer={<button type="button">Сохранить</button>}
      >
        <p>form content</p>
      </Modal>,
    );

    const dialog = screen.getByRole("dialog");
    const footer = dialog.querySelector(".modal-footer");
    const body = dialog.querySelector(".modal-body");

    expect(footer).not.toBeNull();
    expect(body).not.toBeNull();
    expect(body?.contains(footer as Node)).toBe(false);
    expect(footer?.textContent).toBe("Сохранить");
  });

  it("does not render when closed", () => {
    render(
      <Modal open={false} onClose={onClose} title="Скрыто">
        <p>hidden</p>
      </Modal>,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape and on backdrop click, but not on inner click", async () => {
    const user = userEvent.setup();
    render(
      <Modal open onClose={onClose} title="Пара">
        <p>inner</p>
      </Modal>,
    );

    await user.click(screen.getByText("inner"));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
