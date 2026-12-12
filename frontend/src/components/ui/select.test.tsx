import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { Select } from "./select";

const OPTIONS = [
  { value: "monday", label: "Понедельник" },
  { value: "tuesday", label: "Вторник" },
  { value: "wednesday", label: "Среда" },
];

describe("Select", () => {
  const onChange = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows the current label and opens a custom listbox", async () => {
    const user = userEvent.setup();
    render(
      <Select label="День недели" value="monday" options={OPTIONS} onChange={onChange} />,
    );

    const trigger = screen.getByRole("combobox", { name: "День недели" });
    expect(trigger).toHaveTextContent("Понедельник");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("selects an option and closes the listbox", async () => {
    const user = userEvent.setup();
    render(
      <Select label="День недели" value="monday" options={OPTIONS} onChange={onChange} />,
    );

    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "Среда" }));

    expect(onChange).toHaveBeenCalledWith("wednesday");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("supports keyboard selection with arrows and Enter", async () => {
    const user = userEvent.setup();
    render(
      <Select label="День недели" value="monday" options={OPTIONS} onChange={onChange} />,
    );

    const trigger = screen.getByRole("combobox");
    trigger.focus();
    await user.keyboard("{Enter}{ArrowDown}{Enter}");

    expect(onChange).toHaveBeenCalledWith("tuesday");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("closes on Escape without changing the value", async () => {
    const user = userEvent.setup();
    render(
      <Select label="День недели" value="monday" options={OPTIONS} onChange={onChange} />,
    );

    await user.click(screen.getByRole("combobox"));
    await user.keyboard("{Escape}");

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("stops Escape propagation when closing an open listbox", async () => {
    const user = userEvent.setup();
    const onParentKeyDown = jest.fn();
    render(
      <div onKeyDown={onParentKeyDown}>
        <Select label="День недели" value="monday" options={OPTIONS} onChange={onChange} />
      </div>,
    );

    await user.click(screen.getByRole("combobox"));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onParentKeyDown).not.toHaveBeenCalled();
  });
});
