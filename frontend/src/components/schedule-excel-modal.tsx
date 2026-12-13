"use client";

import { AlertCircle, Check, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  api,
  type ApiGroupAdminSummary,
  type ApiScheduleInspection,
  type ApiSchedulePairCreate,
  type ApiScheduleParseResult,
  type ApiScheduleScope,
  type ApiUnresolvedCell,
} from "@/lib/api";
import { WEEK_DAYS } from "@/lib/week";

import { Modal } from "./ui/modal";

export type ScheduleExcelModalProps = {
  open: boolean;
  groupId?: string;
  groupName?: string;
  canPickGroup?: boolean;
  onClose: () => void;
  onImportComplete: () => Promise<void>;
};

type ManualResolvedPair = ApiSchedulePairCreate & { id: string };

type UnresolvedEntry = ApiUnresolvedCell & { _key: string };

type GroupOption = Pick<ApiGroupAdminSummary, "id" | "name">;

type Selection = {
  sheet: string;
  course: number;
  group: string;
};

type ParityFilter = "all" | "numerator" | "denominator";

const PREVIEW_DAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] as const;

const PARITY_LABELS: Record<string, string> = {
  numerator: "Числитель",
  denominator: "Знаменатель",
  both: "Обе недели",
};

function isSameDay(value: string, day: string): boolean {
  return value.trim().toLowerCase() === day.toLowerCase();
}

function normalizeName(name: string): string {
  return name.split(/\s+/).filter(Boolean).join(" ");
}

function fileHasGroup(inspection: ApiScheduleInspection, name: string): boolean {
  const wanted = normalizeName(name);
  return inspection.sheets.some((sheet) =>
    sheet.groups.some((group) => normalizeName(group.name) === wanted),
  );
}

function fileGroupNotice(
  inspection: ApiScheduleInspection,
  selection: Selection,
  groupName?: string,
): string {
  if (!groupName) {
    return `Группа не задана — выбрана «${selection.group}», проверьте выбор.`;
  }
  if (normalizeName(selection.group) === normalizeName(groupName)) {
    return "";
  }
  if (fileHasGroup(inspection, groupName)) {
    return `Группы «${groupName}» нет на выбранном листе — выбрана «${selection.group}».`;
  }
  return `Группы «${groupName}» нет в файле — выбрана «${selection.group}», проверьте выбор.`;
}

function pickDefaultSelection(
  inspection: ApiScheduleInspection,
  preferredGroup?: string,
): Selection | null {
  const wanted = normalizeName(preferredGroup ?? "");
  if (wanted) {
    for (const sheet of inspection.sheets) {
      const match = sheet.groups.find(
        (group) => normalizeName(group.name) === wanted,
      );
      if (match) {
        return { sheet: sheet.name, course: match.course, group: match.name };
      }
    }
  }
  for (const sheet of inspection.sheets) {
    const group = sheet.groups[0];
    if (group) {
      return { sheet: sheet.name, course: group.course, group: group.name };
    }
  }
  return null;
}

export function ScheduleExcelModal({
  open,
  groupId,
  groupName,
  canPickGroup = false,
  onClose,
  onImportComplete,
}: ScheduleExcelModalProps): React.JSX.Element | null {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<ApiScheduleInspection | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [parseResult, setParseResult] = useState<ApiScheduleParseResult | null>(null);
  const [unresolvedList, setUnresolvedList] = useState<UnresolvedEntry[]>([]);
  const [manuallyResolved, setManuallyResolved] = useState<ManualResolvedPair[]>([]);
  const [activeCellSubject, setActiveCellSubject] = useState<Record<string, string>>({});
  const [activeCellParity, setActiveCellParity] = useState<Record<string, string>>({});
  const [activeCellSubgroup, setActiveCellSubgroup] = useState<Record<string, number | null>>({});
  const [targetGroupId, setTargetGroupId] = useState("");
  const [loadedGroups, setLoadedGroups] = useState<GroupOption[]>([]);
  const [fileNotice, setFileNotice] = useState("");
  const [previewDay, setPreviewDay] = useState<string>(WEEK_DAYS[0]);
  const [previewParity, setPreviewParity] = useState<ParityFilter>("all");

  useEffect(() => {
    if (!open || (!canPickGroup && groupId) || loadedGroups.length > 0) {
      return;
    }
    const controller = new AbortController();
    api
      .listAdminGroups({ signal: controller.signal })
      .then((groups) => {
        if (!controller.signal.aborted) {
          setLoadedGroups(groups.map((group) => ({ id: group.id, name: group.name })));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError("Не удалось загрузить список групп");
        }
      });
    return () => {
      controller.abort();
    };
  }, [open, groupId, canPickGroup, loadedGroups.length]);

  const sheet = useMemo(
    () => inspection?.sheets.find((item) => item.name === selection?.sheet),
    [inspection, selection?.sheet],
  );
  const courses = useMemo(
    () => [...new Set((sheet?.groups ?? []).map((group) => group.course))].sort((a, b) => a - b),
    [sheet],
  );
  const groups = useMemo(
    () => (sheet?.groups ?? []).filter((group) => group.course === selection?.course),
    [sheet, selection?.course],
  );
  const scope: ApiScheduleScope | null = useMemo(
    () =>
      selection
        ? {
            sheet_name: selection.sheet,
            course: selection.course,
            group_name: selection.group,
          }
        : null,
    [selection],
  );
  const previewDayCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lesson of parseResult?.lessons ?? []) {
      const matchedDay = WEEK_DAYS.find((dayName) => isSameDay(lesson.day_of_week, dayName));
      if (matchedDay) {
        counts.set(matchedDay, (counts.get(matchedDay) ?? 0) + 1);
      }
    }
    return counts;
  }, [parseResult?.lessons]);
  const previewLessons = useMemo(
    () =>
      (parseResult?.lessons ?? [])
        .filter((lesson) => isSameDay(lesson.day_of_week, previewDay))
        .filter(
          (lesson) =>
            previewParity === "all" ||
            lesson.week_parity === "both" ||
            lesson.week_parity === previewParity,
        )
        .sort(
          (a, b) =>
            a.pair_number - b.pair_number || a.start_time.localeCompare(b.start_time),
        ),
    [parseResult?.lessons, previewDay, previewParity],
  );

  if (!open) {
    return null;
  }

  function handleClose(): void {
    setSelectedFile(null);
    setInspection(null);
    setSelection(null);
    resetParsedState();
    setError("");
    setFileNotice("");
    setTargetGroupId("");
    onClose();
  }

  const ownGroupName =
    loadedGroups.find((group) => group.id === groupId)?.name ||
    groupName ||
    "Моя группа";
  const targetOptions: GroupOption[] = groupId
    ? [
        { id: groupId, name: ownGroupName },
        ...loadedGroups.filter((group) => group.id !== groupId),
      ]
    : loadedGroups;
  const targetGroup = targetGroupId || groupId || targetOptions[0]?.id || "";
  const activeGroupName =
    targetOptions.find((group) => group.id === targetGroup)?.name ?? groupName;

  function resetParsedState(): void {
    setParseResult(null);
    setUnresolvedList([]);
    setManuallyResolved([]);
    setActiveCellSubject({});
    setActiveCellParity({});
    setActiveCellSubgroup({});
    setPreviewDay(WEEK_DAYS[0]);
    setPreviewParity("all");
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("Пожалуйста, выберите файл в формате .xlsx");
      return;
    }

    setSelectedFile(file);
    setError("");
    setFileNotice("");
    setInspection(null);
    setSelection(null);
    resetParsedState();
    setInspecting(true);

    try {
      const result = await api.inspectScheduleWorkbook(file);
      const picked = pickDefaultSelection(result, activeGroupName);
      if (!picked) {
        setError("В файле не найдены листы расписания с группами");
        setSelectedFile(null);
        return;
      }
      setInspection(result);
      setSelection(picked);
      setFileNotice(fileGroupNotice(result, picked, activeGroupName));
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Не удалось прочитать шапку файла",
      );
      setSelectedFile(null);
    } finally {
      setInspecting(false);
    }
  }

  async function handleParse(): Promise<void> {
    if (!selectedFile || !scope) return;

    setParsing(true);
    setError("");
    resetParsedState();

    try {
      const result = await api.parseScheduleWorkbook(selectedFile, scope);
      setParseResult(result);
      setUnresolvedList(
        (result.unresolved_cells || []).map((cell, idx) => ({
          ...cell,
          _key: `${idx}-${cell.day_of_week}-${cell.pair_number}-${cell.raw_text}`,
        })),
      );
      const firstDay = WEEK_DAYS.find((day) =>
        result.lessons.some((lesson) => isSameDay(lesson.day_of_week, day)),
      );
      setPreviewDay(firstDay ?? WEEK_DAYS[0]);
      setPreviewParity("all");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Ошибка при разборе Excel файла");
    } finally {
      setParsing(false);
    }
  }

  function handleResolveCell(cellKey: string): void {
    const item = unresolvedList.find((entry) => entry._key === cellKey);
    if (!item) return;
    if (!targetGroup) {
      setError("Не выбрана учебная группа для сохранения расписания");
      return;
    }

    const subject = (activeCellSubject[cellKey] ?? item.raw_text).trim();
    if (!subject) return;

    const parity = activeCellParity[cellKey] || item.week_parity || "both";
    const subg = activeCellSubgroup[cellKey] !== undefined ? activeCellSubgroup[cellKey] : null;

    const resolved: ManualResolvedPair = {
      id: `manual-${cellKey}-${Date.now()}`,
      group_id: targetGroup,
      day_of_week: item.day_of_week,
      pair_number: item.pair_number,
      start_time: item.start_time,
      end_time: item.end_time,
      week_parity: parity,
      subgroup: subg,
      subject,
      lesson_type: "practice",
    };

    setManuallyResolved((prev) => [...prev, resolved]);
    setUnresolvedList((prev) => prev.filter((entry) => entry._key !== cellKey));
  }

  function handleSkipCell(cellKey: string): void {
    setUnresolvedList((prev) => prev.filter((entry) => entry._key !== cellKey));
  }

  function handleReset(): void {
    setSelectedFile(null);
    setInspection(null);
    setSelection(null);
    setError("");
    setFileNotice("");
    resetParsedState();
  }

  async function handleFinalImport(): Promise<void> {
    if (!selectedFile) return;
    if (!scope) {
      setError("Выберите группу в файле");
      return;
    }
    if (!targetGroup) {
      setError("Не выбрана учебная группа для сохранения расписания");
      return;
    }

    setSaving(true);
    setError("");

    try {
      await api.importScheduleWorkbook(selectedFile, {
        ...scope,
        target_group_id: targetGroup,
      });

      const results = await Promise.allSettled(
        manuallyResolved.map((pair) =>
          api.createSchedulePair({ ...pair, group_id: targetGroup }),
        ),
      );
      const failed = manuallyResolved
        .filter((_, idx) => results[idx].status === "rejected")
        .map((pair) => pair.subject);

      await onImportComplete();
      if (failed.length > 0) {
        setError(`Расписание сохранено, но не удалось добавить пары: ${failed.join(", ")}`);
        return;
      }
      handleClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось импортировать расписание");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={handleClose}
      eyebrow="Импорт расписания"
      title="Загрузка из Excel (.xlsx)"
      maxWidth="680px"
    >
        {error ? (
          <div className="error-banner" role="alert">
            <AlertCircle size={16} />
            {error}
          </div>
        ) : null}

        {fileNotice ? (
          <div
            role="status"
            style={{
              padding: "10px 14px",
              background: "rgba(234, 179, 8, 0.12)",
              color: "#a16207",
              borderRadius: "8px",
              marginBottom: "16px",
              fontSize: "14px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <AlertCircle size={16} />
            {fileNotice}
          </div>
        ) : null}

        {targetOptions.length > 0 ? (
          <label
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              marginBottom: "16px",
            }}
          >
            <span style={{ fontSize: "13px", fontWeight: 500 }}>Группа платформы</span>
            <select
              className="input-select"
              value={targetGroup}
              onChange={(e) => {
                setTargetGroupId(e.target.value);
                setError("");
              }}
            >
              {targetGroup && !targetOptions.some((group) => group.id === targetGroup) ? (
                <option value={targetGroup}>— выберите группу —</option>
              ) : null}
              {targetOptions.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {!parseResult && !parsing && !inspecting && !inspection ? (
          <div
            style={{
              border: "2px dashed var(--border)",
              borderRadius: "12px",
              padding: "32px 20px",
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "12px",
              background: "var(--surface)",
            }}
          >
            <FileSpreadsheet size={40} strokeWidth={1.5} color="var(--primary)" />
            <div>
              <p style={{ fontWeight: 600, marginBottom: "4px" }}>
                Выберите файл расписания в формате Excel
              </p>
              <p style={{ fontSize: "13px", color: "var(--muted)" }}>
                Поддерживаются факультетские таблицы со сложной сеткой (числитель/знаменатель, подгруппы)
              </p>
            </div>
            <label
              className="button button-primary"
              style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "8px" }}
            >
              <Upload size={16} />
              Выбрать .xlsx файл
              <input
                type="file"
                accept=".xlsx"
                onChange={handleFileChange}
                style={{ display: "none" }}
              />
            </label>
          </div>
        ) : null}

        {inspecting ? (
          <div style={{ textAlign: "center", padding: "40px 20px" }}>
            <Loader2
              size={36}
              className="animate-spin"
              style={{ margin: "0 auto 12px", color: "var(--primary)" }}
            />
            <p style={{ fontWeight: 500 }}>Читаем шапку файла…</p>
            <p style={{ fontSize: "13px", color: "var(--muted)" }}>
              Ищем листы, курсы и группы
            </p>
          </div>
        ) : null}

        {inspection && selection && !parseResult && !parsing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <p style={{ fontSize: "13px", color: "var(--muted)" }}>
              Выберите лист, курс и группу — парсер обработает только её колонки.
            </p>
            <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <span style={{ fontSize: "13px", fontWeight: 500 }}>Лист</span>
              <select
                className="input-select"
                value={selection.sheet}
                onChange={(e) => {
                  const next = inspection.sheets.find(
                    (item) => item.name === e.target.value,
                  );
                  const first = next?.groups[0];
                  setFileNotice("");
                  setError("");
                  setSelection(
                    next && first
                      ? { sheet: next.name, course: first.course, group: first.name }
                      : null,
                  );
                }}
              >
                {inspection.sheets.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <span style={{ fontSize: "13px", fontWeight: 500 }}>Курс</span>
              <select
                className="input-select"
                value={selection.course}
                onChange={(e) => {
                  const nextCourse = Number(e.target.value);
                  const first = sheet?.groups.find(
                    (group) => group.course === nextCourse,
                  );
                  if (first) {
                    setFileNotice("");
                    setError("");
                    setSelection({ ...selection, course: nextCourse, group: first.name });
                  }
                }}
              >
                {courses.map((item) => (
                  <option key={item} value={item}>
                    {item} курс
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <span style={{ fontSize: "13px", fontWeight: 500 }}>Группа</span>
              <select
                className="input-select"
                value={selection.group}
                onChange={(e) => {
                  setFileNotice("");
                  setError("");
                  setSelection({ ...selection, group: e.target.value });
                }}
              >
                {groups.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>

            <div style={{ display: "flex", justifyContent: "space-between", marginTop: "8px" }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={handleReset}
              >
                Выбрать другой файл
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => void handleParse()}
              >
                Разобрать выбранную группу
              </button>
            </div>
          </div>
        ) : null}

        {parsing ? (
          <div style={{ textAlign: "center", padding: "40px 20px" }}>
            <Loader2
              size={36}
              className="animate-spin"
              style={{ margin: "0 auto 12px", color: "var(--primary)" }}
            />
            <p style={{ fontWeight: 500 }}>Анализируем сетку расписания и ячейки…</p>
            <p style={{ fontSize: "13px", color: "var(--muted)" }}>
              Распознаём предметы, преподавателей и аудитории (сложные ячейки доразмечает ИИ)
            </p>
          </div>
        ) : null}

        {parseResult ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr",
                gap: "12px",
                background: "var(--surface-muted)",
                padding: "16px",
                borderRadius: "12px",
              }}
            >
              <div>
                <p style={{ fontSize: "12px", color: "var(--muted)" }}>Распознано пар</p>
                <strong style={{ fontSize: "20px", color: "var(--accent-green)" }}>
                  {parseResult.lessons.length}
                </strong>
              </div>
              <div>
                <p style={{ fontSize: "12px", color: "var(--muted)" }}>Спорных ячеек</p>
                <strong style={{ fontSize: "20px", color: unresolvedList.length > 0 ? "var(--accent-amber)" : "inherit" }}>
                  {unresolvedList.length}
                </strong>
              </div>
              <div>
                <p style={{ fontSize: "12px", color: "var(--muted)" }}>Доразмечено вручную</p>
                <strong style={{ fontSize: "20px", color: "var(--primary)" }}>
                  {manuallyResolved.length}
                </strong>
              </div>
              {parseResult.llm_parsed_count > 0 ? (
                <div>
                  <p style={{ fontSize: "12px", color: "var(--muted)" }}>Распознано ИИ</p>
                  <strong style={{ fontSize: "20px", color: "var(--accent-amber)" }}>
                    {parseResult.llm_parsed_count}
                  </strong>
                </div>
              ) : null}
            </div>

            <section className="import-preview" aria-label="Предпросмотр расписания">
              <div className="import-preview-head">
                <div
                  className="import-day-tabs"
                  role="group"
                  aria-label="Дни расписания"
                >
                  {PREVIEW_DAY_LABELS.map((label, index) => {
                    const dayName = WEEK_DAYS[index];
                    const count = previewDayCounts.get(dayName) ?? 0;
                    return (
                      <button
                        key={dayName}
                        type="button"
                        className={dayName === previewDay ? "is-active" : ""}
                        aria-pressed={dayName === previewDay}
                        aria-label={label}
                        onClick={() => setPreviewDay(dayName)}
                      >
                        {label}
                        {count > 0 ? <span>{count}</span> : null}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="segmented-control"
                  role="group"
                  aria-label="Четность недели"
                >
                  {(["all", "numerator", "denominator"] as ParityFilter[]).map(
                    (value) => (
                      <button
                        key={value}
                        type="button"
                        className={previewParity === value ? "is-active" : ""}
                        aria-pressed={previewParity === value}
                        onClick={() => setPreviewParity(value)}
                      >
                        {value === "all"
                          ? "Все"
                          : value === "numerator"
                            ? "Числитель"
                            : "Знаменатель"}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div className="import-preview-table-wrap">
                <table className="import-preview-table" aria-label="Распознанные пары">
                  <thead>
                    <tr>
                      <th>Время</th>
                      <th>Пара</th>
                      <th>Числитель/знаменатель</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewLessons.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="import-preview-empty">
                          На этот день ничего не распознано
                        </td>
                      </tr>
                    ) : (
                      previewLessons.map((lesson, index) => (
                        <tr
                          key={`${lesson.day_of_week}-${lesson.pair_number}-${lesson.subject}-${lesson.week_parity}-${index}`}
                        >
                          <td className="import-preview-time">
                            {lesson.start_time}–{lesson.end_time}
                          </td>
                          <td>
                            <strong>
                              {lesson.subject}
                              {lesson.parsed_by === "llm" ? (
                                <span
                                  className="import-llm-badge"
                                  title="Распознано через ИИ — проверьте точность"
                                >
                                  ИИ
                                </span>
                              ) : null}
                            </strong>
                            {lesson.teacher || lesson.room ? (
                              <small>
                                {[lesson.teacher, lesson.room]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            ) : null}
                            {lesson.subgroup ? (
                              <small>Подгруппа {lesson.subgroup}</small>
                            ) : null}
                          </td>
                          <td>
                            <span
                              className={`import-parity is-${
                                lesson.week_parity || "both"
                              }`}
                            >
                              {PARITY_LABELS[lesson.week_parity] ?? lesson.week_parity}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {unresolvedList.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <h3 style={{ fontSize: "15px", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
                    <AlertCircle size={16} color="var(--accent-amber)" />
                    Спорные / нераспознанные ячейки ({unresolvedList.length})
                  </h3>
                  <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                    Выберите предмет и параметры или пропустите
                  </span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "280px", overflowY: "auto" }}>
                  {unresolvedList.map((item) => (
                    <div
                      key={item._key}
                      style={{
                        padding: "12px",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        background: "var(--surface)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--primary)" }}>
                          {item.day_of_week}, пара {item.pair_number} ({item.start_time}–{item.end_time})
                        </span>
                        <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                          Группа: {item.group}
                        </span>
                      </div>
                      <p style={{ fontSize: "13px", background: "var(--surface-muted)", padding: "6px 10px", borderRadius: "6px", marginBottom: "10px", fontStyle: "italic" }}>
                        Исходный текст: «{item.raw_text}»
                      </p>

                      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: "8px", marginBottom: "8px" }}>
                        <input
                          type="text"
                          className="input-text"
                          placeholder="Название предмета"
                          value={activeCellSubject[item._key] !== undefined ? activeCellSubject[item._key] : item.raw_text}
                          onChange={(e) =>
                            setActiveCellSubject((prev) => ({ ...prev, [item._key]: e.target.value }))
                          }
                          style={{ padding: "6px 10px", fontSize: "13px" }}
                        />
                        <select
                          className="input-select"
                          value={activeCellParity[item._key] || item.week_parity}
                          onChange={(e) =>
                            setActiveCellParity((prev) => ({ ...prev, [item._key]: e.target.value }))
                          }
                          style={{ padding: "6px 10px", fontSize: "13px" }}
                        >
                          <option value="both">Обе недели</option>
                          <option value="numerator">Числитель</option>
                          <option value="denominator">Знаменатель</option>
                        </select>
                        <select
                          className="input-select"
                          value={activeCellSubgroup[item._key] ?? "all"}
                          onChange={(e) =>
                            setActiveCellSubgroup((prev) => ({
                              ...prev,
                              [item._key]: e.target.value === "all" ? null : Number(e.target.value),
                            }))
                          }
                          style={{ padding: "6px 10px", fontSize: "13px" }}
                        >
                          <option value="all">Вся группа</option>
                          <option value="1">Подгруппа 1</option>
                          <option value="2">Подгруппа 2</option>
                        </select>
                      </div>

                      <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => handleSkipCell(item._key)}
                          style={{ padding: "4px 10px", fontSize: "12px" }}
                        >
                          Пропустить
                        </button>
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => handleResolveCell(item._key)}
                          style={{ padding: "4px 10px", fontSize: "12px" }}
                        >
                          <Check size={14} />
                          Добавить в расписание
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "12px",
                  background: "var(--accent-green-soft)",
                  color: "var(--accent-green)",
                  borderRadius: "8px",
                  fontSize: "14px",
                }}
              >
                <CheckCircle2 size={18} />
                Все ячейки таблицы успешно распознаны!
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "12px" }}>
              <button
                type="button"
                className="button button-secondary"
                onClick={handleReset}
                disabled={saving}
              >
                Выбрать другой файл
              </button>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={handleClose}
                  disabled={saving}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={handleFinalImport}
                  disabled={saving}
                >
                  {saving ? "Импортируем…" : "Сохранить в расписание группы"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
    </Modal>
  );
}
