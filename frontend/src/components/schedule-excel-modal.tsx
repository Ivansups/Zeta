"use client";

import { AlertCircle, Check, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { useState } from "react";

import {
  api,
  type ApiScheduleInspection,
  type ApiSchedulePairCreate,
  type ApiScheduleParseResult,
  type ApiScheduleScope,
  type ApiUnresolvedCell,
} from "@/lib/api";

import { Modal } from "./ui/modal";

export type ScheduleExcelModalProps = {
  open: boolean;
  groupId?: string;
  groupName?: string;
  onClose: () => void;
  onImportComplete: () => Promise<void>;
};

type ManualResolvedPair = ApiSchedulePairCreate & { id: string };

type Selection = {
  sheet: string;
  course: number;
  group: string;
};

function normalizeName(name: string): string {
  return name.split(/\s+/).filter(Boolean).join(" ");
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
  const [unresolvedList, setUnresolvedList] = useState<ApiUnresolvedCell[]>([]);
  const [manuallyResolved, setManuallyResolved] = useState<ManualResolvedPair[]>([]);
  const [activeCellSubject, setActiveCellSubject] = useState<Record<number, string>>({});
  const [activeCellParity, setActiveCellParity] = useState<Record<number, string>>({});
  const [activeCellSubgroup, setActiveCellSubgroup] = useState<Record<number, number | null>>({});

  if (!open) {
    return null;
  }

  const sheet = inspection?.sheets.find((item) => item.name === selection?.sheet);
  const courses = [
    ...new Set((sheet?.groups ?? []).map((group) => group.course)),
  ].sort((a, b) => a - b);
  const groups = (sheet?.groups ?? []).filter(
    (group) => group.course === selection?.course,
  );
  const scope: ApiScheduleScope | null = selection
    ? {
        sheet_name: selection.sheet,
        course: selection.course,
        group_name: selection.group,
      }
    : null;

  function resetParsedState(): void {
    setParseResult(null);
    setUnresolvedList([]);
    setManuallyResolved([]);
    setActiveCellSubject({});
    setActiveCellParity({});
    setActiveCellSubgroup({});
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
    setInspection(null);
    setSelection(null);
    resetParsedState();
    setInspecting(true);

    try {
      const result = await api.inspectScheduleWorkbook(file);
      const picked = pickDefaultSelection(result, groupName);
      if (!picked) {
        setError("В файле не найдены листы расписания с группами");
        setSelectedFile(null);
        return;
      }
      setInspection(result);
      setSelection(picked);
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
      setUnresolvedList(result.unresolved_cells || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Ошибка при разборе Excel файла");
    } finally {
      setParsing(false);
    }
  }

  function handleResolveCell(index: number): void {
    const item = unresolvedList[index];
    if (!item) return;

    const subject = (activeCellSubject[index] || item.raw_text).trim();
    if (!subject) return;

    const parity = activeCellParity[index] || item.week_parity || "both";
    const subg = activeCellSubgroup[index] !== undefined ? activeCellSubgroup[index] : null;

    const resolved: ManualResolvedPair = {
      id: `manual-${index}-${Date.now()}`,
      group_id: groupId,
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
    setUnresolvedList((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSkipCell(index: number): void {
    setUnresolvedList((prev) => prev.filter((_, i) => i !== index));
  }

  function handleReset(): void {
    setSelectedFile(null);
    setInspection(null);
    setSelection(null);
    resetParsedState();
  }

  async function handleFinalImport(): Promise<void> {
    if (!selectedFile) return;

    setSaving(true);
    setError("");

    try {
      await api.importScheduleWorkbook(selectedFile, scope ?? undefined);

      if (manuallyResolved.length > 0) {
        for (const pair of manuallyResolved) {
          await api.createSchedulePair(pair).catch(() => null);
        }
      }

      await onImportComplete();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Не удалось импортировать расписание");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      eyebrow="Импорт расписания"
      title="Загрузка из Excel (.xlsx)"
      maxWidth="680px"
    >
        {error ? (
          <div
            className="error-banner"
            style={{
              padding: "10px 14px",
              background: "rgba(239, 68, 68, 0.1)",
              color: "#dc2626",
              borderRadius: "8px",
              marginBottom: "16px",
              fontSize: "14px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            <AlertCircle size={16} />
            {error}
          </div>
        ) : null}

        {!parseResult && !parsing && !inspecting && !inspection ? (
          <div
            style={{
              border: "2px dashed var(--border-color, #e2e8f0)",
              borderRadius: "12px",
              padding: "32px 20px",
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "12px",
              background: "var(--card-bg, #ffffff)",
            }}
          >
            <FileSpreadsheet size={40} strokeWidth={1.5} color="var(--primary, #3b82f6)" />
            <div>
              <p style={{ fontWeight: 600, marginBottom: "4px" }}>
                Выберите файл расписания в формате Excel
              </p>
              <p style={{ fontSize: "13px", color: "var(--muted, #64748b)" }}>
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
              style={{ margin: "0 auto 12px", color: "var(--primary, #3b82f6)" }}
            />
            <p style={{ fontWeight: 500 }}>Читаем шапку файла…</p>
            <p style={{ fontSize: "13px", color: "var(--muted, #64748b)" }}>
              Ищем листы, курсы и группы
            </p>
          </div>
        ) : null}

        {inspection && selection && !parseResult && !parsing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <p style={{ fontSize: "13px", color: "var(--muted, #64748b)" }}>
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
                onChange={(e) =>
                  setSelection({ ...selection, group: e.target.value })
                }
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
              style={{ margin: "0 auto 12px", color: "var(--primary, #3b82f6)" }}
            />
            <p style={{ fontWeight: 500 }}>Анализируем сетку расписания и ячейки…</p>
            <p style={{ fontSize: "13px", color: "var(--muted, #64748b)" }}>
              Распознаём предметы, преподавателей и аудитории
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
                background: "var(--surface-color, #f8fafc)",
                padding: "16px",
                borderRadius: "12px",
              }}
            >
              <div>
                <p style={{ fontSize: "12px", color: "var(--muted, #64748b)" }}>Распознано пар</p>
                <strong style={{ fontSize: "20px", color: "#16a34a" }}>
                  {parseResult.lessons.length}
                </strong>
              </div>
              <div>
                <p style={{ fontSize: "12px", color: "var(--muted, #64748b)" }}>Спорных ячеек</p>
                <strong style={{ fontSize: "20px", color: unresolvedList.length > 0 ? "#eab308" : "inherit" }}>
                  {unresolvedList.length}
                </strong>
              </div>
              <div>
                <p style={{ fontSize: "12px", color: "var(--muted, #64748b)" }}>Доразмечено вручную</p>
                <strong style={{ fontSize: "20px", color: "#2563eb" }}>
                  {manuallyResolved.length}
                </strong>
              </div>
            </div>

            {unresolvedList.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <h3 style={{ fontSize: "15px", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
                    <AlertCircle size={16} color="#eab308" />
                    Спорные / нераспознанные ячейки ({unresolvedList.length})
                  </h3>
                  <span style={{ fontSize: "12px", color: "var(--muted, #64748b)" }}>
                    Выберите предмет и параметры или пропустите
                  </span>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "280px", overflowY: "auto" }}>
                  {unresolvedList.map((item, idx) => (
                    <div
                      key={`unresolved-${idx}-${item.raw_text}`}
                      style={{
                        padding: "12px",
                        border: "1px solid var(--border-color, #e2e8f0)",
                        borderRadius: "8px",
                        background: "var(--card-bg, #ffffff)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--primary, #3b82f6)" }}>
                          {item.day_of_week}, пара {item.pair_number} ({item.start_time}–{item.end_time})
                        </span>
                        <span style={{ fontSize: "12px", color: "var(--muted, #64748b)" }}>
                          Группа: {item.group}
                        </span>
                      </div>
                      <p style={{ fontSize: "13px", background: "var(--surface-color, #f1f5f9)", padding: "6px 10px", borderRadius: "6px", marginBottom: "10px", fontStyle: "italic" }}>
                        Исходный текст: «{item.raw_text}»
                      </p>

                      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: "8px", marginBottom: "8px" }}>
                        <input
                          type="text"
                          className="input-text"
                          placeholder="Название предмета"
                          value={activeCellSubject[idx] !== undefined ? activeCellSubject[idx] : item.raw_text}
                          onChange={(e) =>
                            setActiveCellSubject((prev) => ({ ...prev, [idx]: e.target.value }))
                          }
                          style={{ padding: "6px 10px", fontSize: "13px" }}
                        />
                        <select
                          className="input-select"
                          value={activeCellParity[idx] || item.week_parity}
                          onChange={(e) =>
                            setActiveCellParity((prev) => ({ ...prev, [idx]: e.target.value }))
                          }
                          style={{ padding: "6px 10px", fontSize: "13px" }}
                        >
                          <option value="both">Обе недели</option>
                          <option value="numerator">Числитель</option>
                          <option value="denominator">Знаменатель</option>
                        </select>
                        <select
                          className="input-select"
                          value={activeCellSubgroup[idx] ?? "all"}
                          onChange={(e) =>
                            setActiveCellSubgroup((prev) => ({
                              ...prev,
                              [idx]: e.target.value === "all" ? null : Number(e.target.value),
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
                          onClick={() => handleSkipCell(idx)}
                          style={{ padding: "4px 10px", fontSize: "12px" }}
                        >
                          Пропустить
                        </button>
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => handleResolveCell(idx)}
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
                  background: "rgba(34, 197, 94, 0.1)",
                  color: "#16a34a",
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
                  onClick={onClose}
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
