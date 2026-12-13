import { render, screen } from "@testing-library/react";

import {
  GroupListSkeleton,
  GroupSettingsSkeleton,
  HomeworkSkeleton,
  ScheduleSkeleton,
  SkeletonPage,
} from "./skeleton";

describe("Skeleton components", () => {
  it.each(["schedule", "homework", "admin", "settings"] as const)(
    "renders SkeletonPage for %s route without plain loading text",
    (variant) => {
      render(<SkeletonPage variant={variant} />);

      const status = screen.getByRole("status");
      expect(status).toHaveAttribute("aria-busy", "true");
      expect(status).not.toHaveTextContent(/Подождите|Загружаем расписание/i);
    },
  );

  it("renders ScheduleSkeleton with accessible busy status", () => {
    const { container } = render(<ScheduleSkeleton />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector(".skeleton-toolbar")).toBeInTheDocument();
    expect(container.querySelector(".skeleton-week-strip")).toBeInTheDocument();
    expect(container.querySelectorAll(".skeleton-lesson-card")).toHaveLength(3);
  });

  it("omits the page chrome when the real controls are already on screen", () => {
    const { container } = render(<ScheduleSkeleton withChrome={false} />);
    expect(container.querySelector(".skeleton-toolbar")).toBeNull();
    expect(container.querySelector(".skeleton-week-strip")).toBeNull();
    expect(container.querySelectorAll(".skeleton-lesson-card")).toHaveLength(3);
  });

  it("renders HomeworkSkeleton with accessible busy status", () => {
    render(<HomeworkSkeleton />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
  });

  it("renders GroupListSkeleton with accessible busy status", () => {
    render(<GroupListSkeleton />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
  });

  it("renders GroupSettingsSkeleton with accessible busy status", () => {
    render(<GroupSettingsSkeleton />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
  });
});
