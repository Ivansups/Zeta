export type SkeletonRouteVariant = "schedule" | "homework" | "admin" | "settings";

export function SkeletonBlock({
  className = "",
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <span
      className={className ? `skeleton-bar ${className}` : "skeleton-bar"}
      aria-hidden="true"
    />
  );
}

export function ScheduleSkeleton({
  withChrome = true,
}: {
  /** Route loading renders the toolbar and week strip itself; embedded loaders skip them. */
  withChrome?: boolean;
}): React.JSX.Element {
  return (
    <div
      className="skeleton-stack"
      role="status"
      aria-busy="true"
      aria-label="Загрузка расписания"
    >
      {withChrome ? (
        <>
          <div className="skeleton-toolbar" aria-hidden="true">
            <SkeletonBlock className="skeleton-w-140 skeleton-h-lg" />
            <SkeletonBlock className="skeleton-w-120 skeleton-h-lg" />
          </div>
          <div className="skeleton-week-strip" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6].map((day) => (
              <SkeletonBlock className="skeleton-day-pill" key={day} />
            ))}
          </div>
        </>
      ) : null}
      {[0, 1, 2].map((idx) => (
        <div className="skeleton-card skeleton-lesson-card" key={idx}>
          <div className="skeleton-time-col">
            <SkeletonBlock className="skeleton-w-56 skeleton-h-md" />
            <SkeletonBlock className="skeleton-w-40 skeleton-h-sm" />
          </div>
          <div className="skeleton-main-col">
            <SkeletonBlock className="skeleton-w-72 skeleton-h-sm" />
            <SkeletonBlock className="skeleton-w-70p skeleton-h-lg" />
            <SkeletonBlock className="skeleton-w-45p skeleton-h-sm" />
            <SkeletonBlock className="skeleton-w-80 skeleton-h-md" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomeworkSkeleton(): React.JSX.Element {
  return (
    <div
      className="kanban-grid skeleton-kanban"
      style={{ "--kanban-cols": 4 } as React.CSSProperties}
      role="status"
      aria-busy="true"
      aria-label="Загрузка домашних заданий"
    >
      {[0, 1, 2, 3].map((colIdx) => (
        <div className="kanban-column skeleton-column" key={colIdx}>
          <div className="kanban-column-header">
            <span className="skeleton-column-heading">
              <SkeletonBlock className="skeleton-w-96 skeleton-h-md" />
              <SkeletonBlock className="skeleton-w-120 skeleton-h-sm" />
            </span>
            <SkeletonBlock className="skeleton-badge" />
          </div>
          <div className="kanban-card-list">
            {[0, 1].map((cardIdx) => (
              <div className="skeleton-card skeleton-hw-card" key={cardIdx}>
                <div className="skeleton-hw-topline">
                  <SkeletonBlock className="skeleton-w-40 skeleton-h-sm" />
                  <SkeletonBlock className="skeleton-w-56 skeleton-h-sm" />
                </div>
                <SkeletonBlock className="skeleton-w-85p skeleton-h-md" />
                <SkeletonBlock className="skeleton-w-65p skeleton-h-sm" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function GroupListSkeleton(): React.JSX.Element {
  return (
    <div
      className="skeleton-stack"
      role="status"
      aria-busy="true"
      aria-label="Загрузка списка групп"
    >
      {[0, 1, 2].map((idx) => (
        <div className="skeleton-card skeleton-group-card" key={idx}>
          <SkeletonBlock className="skeleton-w-140 skeleton-h-md" />
          <SkeletonBlock className="skeleton-w-96" />
        </div>
      ))}
    </div>
  );
}

export function GroupSettingsSkeleton(): React.JSX.Element {
  return (
    <div
      className="settings-group"
      role="status"
      aria-busy="true"
      aria-label="Загрузка настроек группы"
    >
      <div className="settings-row static-row">
        <span className="skeleton-circle" aria-hidden="true" />
        <span className="skeleton-stack-tight">
          <SkeletonBlock className="skeleton-w-140 skeleton-h-md" />
          <SkeletonBlock className="skeleton-w-96" />
        </span>
      </div>
    </div>
  );
}

export function SkeletonPage({
  variant = "schedule",
}: {
  variant?: SkeletonRouteVariant;
}): React.JSX.Element {
  return (
    <div className="app-frame skeleton-page" aria-busy="true">
      <aside className="sidebar skeleton-sidebar" aria-hidden="true">
        <div className="skeleton-brand">
          <span className="skeleton-circle" />
          <SkeletonBlock className="skeleton-w-72 skeleton-h-md" />
        </div>
        <div className="skeleton-nav-group">
          {[0, 1, 2, 3].map((idx) => (
            <SkeletonBlock className="skeleton-nav-item" key={idx} />
          ))}
        </div>
      </aside>

      <main className="main-area">
        <div className="page-wrap">
          <div className="skeleton-header">
            <SkeletonBlock className="skeleton-w-110 skeleton-h-sm" />
            <SkeletonBlock className="skeleton-w-220 skeleton-h-xl" />
            <SkeletonBlock className="skeleton-w-180" />
          </div>

          {variant === "homework" ? (
            <HomeworkSkeleton />
          ) : variant === "admin" ? (
            <GroupListSkeleton />
          ) : variant === "settings" ? (
            <GroupSettingsSkeleton />
          ) : (
            <ScheduleSkeleton />
          )}
        </div>
      </main>
    </div>
  );
}
