"use client";

import { Loader2, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import type { ApiHomeworkPreview } from "@/lib/api";
import type { HomeworkDraft, Lesson, Subgroup } from "@/lib/types";

type HomeworkEditorProps = {
  open: boolean;
  lessons: Lesson[];
  forcePersonal?: boolean;
  lockPersonal?: boolean;
  initialData?: {
    id?: string;
    lessonId?: string;
    lessonDate?: string;
    subject?: string;
    subgroup?: Subgroup | "all";
    description?: string;
    dueDate?: string;
    isPersonal?: boolean;
  } | null;
  onClose: () => void;
  onSave: (draft: HomeworkDraft) => Promise<void> | void;
  onDelete?: (homeworkId: string) => Promise<void> | void;
  onParse?: (text: string) => Promise<ApiHomeworkPreview>;
};

function findMatchingLesson(lessons: Lesson[], parsedSubject: string): Lesson | undefined {
  const needle = parsedSubject.trim().toLowerCase();
  if (!needle) {
    return undefined;
  }
  return (
    lessons.find((lesson) => lesson.subject.trim().toLowerCase() === needle) ??
    lessons.find((lesson) => {
      const hay = lesson.subject.trim().toLowerCase();
      return hay.includes(needle) || needle.includes(hay);
    })
  );
}

function HomeworkEditorForm({
  lessons,
  forcePersonal = false,
  lockPersonal = false,
  initialData,
  onClose,
  onSave,
  onDelete,
  onParse,
}: Omit<HomeworkEditorProps, "open">): React.JSX.Element {
  const isEdit = Boolean(initialData?.id);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [previousDescription, setPreviousDescription] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState("");

  const defaultLesson = isEdit
    ? lessons.find((lesson) => lesson.id === initialData?.lessonId)
    : (lessons.find((lesson) => lesson.id === initialData?.lessonId) ?? lessons[0]);

  const [lessonId, setLessonId] = useState(initialData?.lessonId ?? defaultLesson?.id ?? "");
  const [subject, setSubject] = useState(initialData?.subject ?? "");
  const [subgroup, setSubgroup] = useState<Subgroup | "all">(
    initialData?.subgroup ?? defaultLesson?.subgroup ?? "all",
  );
  const [dueDate, setDueDate] = useState(
    initialData?.dueDate ?? defaultLesson?.date ?? "",
  );
  const [noDeadline, setNoDeadline] = useState(Boolean(initialData?.id && !initialData?.dueDate));
  const [isPersonal, setIsPersonal] = useState(forcePersonal || (initialData?.isPersonal ?? false));
  const [description, setDescription] = useState(initialData?.description ?? "");
  const [errors, setErrors] = useState<{
    description?: string;
    dueDate?: string;
  }>({});

  const selectedLesson = lessons.find((lesson) => lesson.id === lessonId);
  const effectivePersonal = forcePersonal || isPersonal;

  function resetAndClose(): void {
    setDescription("");
    setPreviousDescription(null);
    setAiStatus("");
    setErrors({});
    setSubmitError("");
    onClose();
  }

  function handleLessonChange(newLessonId: string): void {
    setLessonId(newLessonId);
    if (!isEdit && !initialData?.dueDate) {
      const lesson = lessons.find((item) => item.id === newLessonId);
      if (lesson) {
        setDueDate(lesson.date);
        if (lesson.subgroup !== "all") {
          setSubgroup(lesson.subgroup);
        }
      }
    }
  }

  async function handleAnalyzeAndFinetune(): Promise<void> {
    const raw = description.trim();
    if (!raw) {
      setErrors((prev) => ({
        ...prev,
        description: "Введите текст задания для анализа AI",
      }));
      return;
    }
    if (!onParse) {
      return;
    }

    setParsing(true);
    setSubmitError("");
    setAiStatus("");
    try {
      const parsed = await onParse(raw);
      setPreviousDescription(description);
      setDescription(parsed.description || raw);

      const matchedLesson = findMatchingLesson(lessons, parsed.subject);
      if (matchedLesson) {
        setLessonId(matchedLesson.id);
        setSubject("");
      } else if (parsed.subject.trim()) {
        setLessonId("");
        setSubject(parsed.subject.trim());
      }

      if (parsed.subgroup === 1 || parsed.subgroup === 2) {
        setSubgroup(parsed.subgroup);
      }

      if (parsed.deadline) {
        setDueDate(parsed.deadline.slice(0, 10));
        setNoDeadline(false);
      }

      const filledAny = Boolean(
        parsed.subject.trim() || parsed.deadline || parsed.subgroup,
      );
      setAiStatus(
        filledAny
          ? "Поля заполнены и текст улучшен AI — проверьте перед сохранением."
          : "Текст улучшен AI — предмет и дата не указаны, проверьте поля.",
      );
      setErrors({});
    } catch (error) {
      setErrors((prev) => ({
        ...prev,
        description:
          error instanceof Error ? error.message : "Не удалось проанализировать текст",
      }));
    } finally {
      setParsing(false);
    }
  }

  function handleUndoAi(): void {
    if (previousDescription !== null) {
      setDescription(previousDescription);
      setPreviousDescription(null);
      setAiStatus("");
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const newErrors: { description?: string; dueDate?: string } = {};

    if (!description.trim()) {
      newErrors.description = "Добавьте описание задания";
    }

    if (!noDeadline && !dueDate.trim()) {
      newErrors.dueDate = "Укажите дату сдачи или отметьте 'Без дедлайна'";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setSaving(true);
    setSubmitError("");
    const resolvedSubject = subject.trim() || selectedLesson?.subject;
    try {
      await onSave({
        ...(initialData?.id ? { id: initialData.id } : {}),
        lessonId: effectivePersonal ? "" : lessonId,
        lessonDate:
          effectivePersonal || !lessonId
            ? null
            : (selectedLesson?.date ?? initialData?.lessonDate ?? null),
        ...((effectivePersonal || !lessonId) && resolvedSubject
          ? { subject: resolvedSubject }
          : {}),
        subgroup,
        dueDate: noDeadline ? null : (dueDate.trim() || selectedLesson?.date || ""),
        noDeadline,
        isPersonal: effectivePersonal,
        description: description.trim(),
      });
      resetAndClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Не удалось сохранить задание",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!onDelete || !initialData?.id) {
      return;
    }

    setSaving(true);
    setSubmitError("");
    try {
      await onDelete(initialData.id);
      resetAndClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Не удалось удалить задание",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={resetAndClose}
      eyebrow={
        isEdit
          ? "Редактирование"
          : effectivePersonal
            ? "Личная задача"
            : "Новое задание"
      }
      title={
        isEdit
          ? "Редактировать ДЗ"
          : effectivePersonal
            ? "Новая личная задача"
            : "Создать ДЗ"
      }
      footer={
        <div className="modal-actions-row">
          <div style={{ display: "flex", gap: 8 }}>
            {isEdit && onDelete ? (
              <button
                className="button button-danger"
                type="button"
                onClick={() => void handleDelete()}
                disabled={saving || parsing}
              >
                <Trash2 size={16} />
                Удалить
              </button>
            ) : null}
            <button className="button button-secondary" type="button" onClick={resetAndClose}>
              Отмена
            </button>
          </div>
          <button
            className="button button-primary"
            type="submit"
            form="homework-form"
            disabled={saving || parsing}
          >
            {isEdit ? "Сохранить изменения" : "Сохранить ДЗ"}
          </button>
        </div>
      }
    >
      <form id="homework-form" className="editor-form" onSubmit={handleSubmit}>
        <div className="editor-description-header">
          <label className="field-label" htmlFor="description" style={{ margin: 0 }}>
            Описание задания
          </label>
          {onParse ? (
            <button
              className="button button-secondary ai-finetune-button"
              type="button"
              onClick={() => void handleAnalyzeAndFinetune()}
              disabled={saving || parsing}
            >
              {parsing ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Sparkles size={14} />
              )}
              {parsing ? "Анализируем…" : "Улучшить с AI"}
            </button>
          ) : null}
        </div>
        <textarea
          id="description"
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
            setErrors((prev) => ({ ...prev, description: undefined }));
          }}
          placeholder="Вставьте текст из чата или опишите задание своими словами…"
          rows={4}
          aria-describedby={errors.description ? "description-error" : undefined}
        />
        {aiStatus ? (
          <div className="ai-inline-banner" role="status">
            <Sparkles size={15} />
            <span>{aiStatus}</span>
            {previousDescription !== null ? (
              <button
                type="button"
                className="ai-undo-button"
                onClick={handleUndoAi}
              >
                <RotateCcw size={13} />
                Отменить
              </button>
            ) : null}
          </div>
        ) : null}
        {errors.description ? (
          <p className="field-error" id="description-error" role="alert">
            {errors.description}
          </p>
        ) : null}

        <span className="field-label">Пара</span>
        <Select
          label="Пара"
          value={lessonId}
          disabled={effectivePersonal}
          options={[
            ...(isEdit || !lessonId || lessons.length === 0
              ? [{ value: "", label: "Без привязки к паре" }]
              : []),
            ...lessons.map((lesson) => ({
              value: lesson.id,
              label: `${lesson.subject} (${lesson.kind})`,
            })),
          ]}
          onChange={(value) => handleLessonChange(value)}
        />
        <p className="picker-caption">
          {effectivePersonal
            ? "Личная задача не привязывается к паре"
            : selectedLesson
              ? `${selectedLesson.dayLabel} · ${selectedLesson.time}–${selectedLesson.endTime}`
              : lessons.length > 0
                ? "Задание не привязано к паре"
                : "Нет пар для привязки задания"}
        </p>

        {effectivePersonal || !lessonId ? (
          <>
            <label className="field-label" htmlFor="homework-subject">
              Предмет
            </label>
            <input
              className="field-input"
              id="homework-subject"
              type="text"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder={selectedLesson?.subject ?? "Например: Алгоритмы"}
            />
          </>
        ) : null}

        <span className="field-label">Подгруппа</span>
        <Select
          label="Подгруппа"
          value={String(subgroup)}
          options={[
            { value: "all", label: "Вся группа" },
            { value: "1", label: "Подгруппа 1" },
            { value: "2", label: "Подгруппа 2" },
          ]}
          onChange={(value) => setSubgroup(value === "all" ? "all" : (Number(value) as Subgroup))}
        />

        <div className="editor-checkbox-row">
          <label className="editor-checkbox-label">
            <input
              type="checkbox"
              checked={effectivePersonal}
              disabled={forcePersonal || lockPersonal}
              onChange={(e) => setIsPersonal(e.target.checked)}
            />
            Личная задача (только для меня)
          </label>
        </div>

        <div className="editor-deadline-header">
          <label className="field-label" htmlFor="dueDate" style={{ margin: 0 }}>
            Дата сдачи
          </label>
          <label className="editor-checkbox-label is-muted">
            <input
              type="checkbox"
              checked={noDeadline}
              onChange={(e) => {
                setNoDeadline(e.target.checked);
                if (e.target.checked) setErrors((prev) => ({ ...prev, dueDate: undefined }));
              }}
            />
            Без дедлайна
          </label>
        </div>
        {!noDeadline ? (
          <input
            className="field-input"
            id="dueDate"
            type="date"
            value={dueDate}
            onChange={(event) => {
              setDueDate(event.target.value);
              setErrors((prev) => ({ ...prev, dueDate: undefined }));
            }}
            aria-describedby={errors.dueDate ? "dueDate-error" : undefined}
          />
        ) : null}
        {errors.dueDate ? (
          <p className="field-error" id="dueDate-error" role="alert">
            {errors.dueDate}
          </p>
        ) : null}

        {submitError ? (
          <p className="field-error" role="alert">
            {submitError}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

/** Modal wrapper around the homework creation/editing form. */
export function HomeworkEditor({ open, ...props }: HomeworkEditorProps): React.JSX.Element | null {
  if (!open) {
    return null;
  }

  return <HomeworkEditorForm {...props} />;
}
