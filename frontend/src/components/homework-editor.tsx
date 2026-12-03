"use client";

import { ArrowLeft, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import type { ApiHomeworkPreview } from "@/lib/api";
import type { HomeworkDraft, Lesson, Subgroup } from "@/lib/types";

type HomeworkEditorProps = {
  open: boolean;
  lessons: Lesson[];
  initialMode?: "form" | "assistant";
  forcePersonal?: boolean;
  lockPersonal?: boolean;
  initialData?: {
    id?: string;
    lessonId?: string;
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

function HomeworkEditorForm({
  lessons,
  initialMode = "form",
  forcePersonal = false,
  lockPersonal = false,
  initialData,
  onClose,
  onSave,
  onDelete,
  onParse,
}: Omit<HomeworkEditorProps, "open">): React.JSX.Element {
  const isEdit = Boolean(initialData?.id);
  const [mode, setMode] = useState<"form" | "assistant">(initialMode);
  const [assistantStage, setAssistantStage] = useState<"input" | "preview">("input");
  const [assistantPrompt, setAssistantPrompt] = useState("");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState("");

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
    assistantPrompt?: string;
  }>({});

  const selectedLesson = lessons.find((lesson) => lesson.id === lessonId);
  const effectivePersonal = forcePersonal || isPersonal;

  function resetAndClose(): void {
    setMode("form");
    setAssistantStage("input");
    setAssistantPrompt("");
    setDescription("");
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

  async function handleAssistantParse(): Promise<void> {
    if (!assistantPrompt.trim()) {
      setErrors({ assistantPrompt: "Введите текст задания для разбора" });
      return;
    }
    if (!onParse) {
      setErrors({ assistantPrompt: "Ассистент сейчас недоступен" });
      return;
    }

    setParsing(true);
    setSubmitError("");
    try {
      const parsed = await onParse(assistantPrompt);
      const targetLesson = lessons.find((lesson) => lesson.subject === parsed.subject);
      if (targetLesson) {
        setLessonId(targetLesson.id);
      }
      if (parsed.subgroup === 1 || parsed.subgroup === 2) {
        setSubgroup(parsed.subgroup);
      } else {
        setSubgroup("all");
      }
      if (parsed.deadline) {
        setDueDate(parsed.deadline.slice(0, 10));
      }
      setDescription(parsed.description);
      setAssistantStage("preview");
      setErrors({});
    } catch (error) {
      setErrors({
        assistantPrompt:
          error instanceof Error ? error.message : "Не удалось разобрать текст",
      });
    } finally {
      setParsing(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (mode === "assistant" && assistantStage === "input") {
      await handleAssistantParse();
      return;
    }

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
        mode === "assistant"
          ? assistantStage === "preview"
            ? "Распознано с Zeta AI"
            : "Zeta AI"
          : isEdit
            ? "Редактирование"
            : effectivePersonal
              ? "Личная задача"
              : "Новое задание"
      }
      title={
        mode === "assistant"
          ? assistantStage === "preview"
            ? "Предпросмотр черновика"
            : "Черновик с Zeta AI"
          : isEdit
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
                disabled={saving}
              >
                <Trash2 size={16} />
                Удалить
              </button>
            ) : null}
            {mode === "assistant" && assistantStage === "input" ? (
              <button className="button button-secondary" type="button" onClick={resetAndClose}>
                Отмена
              </button>
            ) : mode === "assistant" && assistantStage === "preview" ? (
              <button
                className="button button-secondary"
                type="button"
                onClick={() => setAssistantStage("input")}
              >
                <ArrowLeft size={16} />
                Назад к вводу
              </button>
            ) : (
              <button className="button button-secondary" type="button" onClick={resetAndClose}>
                Отмена
              </button>
            )}
          </div>
          <button
            className="button button-primary"
            type="submit"
            form="homework-form"
            disabled={saving || parsing}
          >
            {mode === "assistant"
              ? assistantStage === "input"
                ? "Разобрать текст"
                : "Сохранить в расписание"
              : isEdit
                ? "Сохранить изменения"
                : "Сохранить ДЗ"}
          </button>
        </div>
      }
    >
      {!forcePersonal ? (
        <div className="mode-switch" role="group" aria-label="Способ создания">
          <button
            className={mode === "form" ? "is-active" : ""}
            type="button"
            onClick={() => {
              setMode("form");
              setErrors({});
            }}
          >
            Вручную
          </button>
          <button
            className={mode === "assistant" ? "is-active" : ""}
            type="button"
            onClick={() => {
              setMode("assistant");
              setErrors({});
            }}
          >
            <Sparkles size={15} />
            С помощником
          </button>
        </div>
      ) : null}

      <form id="homework-form" className="editor-form" onSubmit={handleSubmit}>
        {mode === "assistant" && assistantStage === "input" ? (
          <>
            <div className="assistant-note">
              <Sparkles size={18} />
              <p>Опишите задание своими словами. Сервер распознает предмет, дату и задание.</p>
            </div>
            <label className="field-label" htmlFor="assistant-prompt">
              Текст для разбора
            </label>
            <textarea
              id="assistant-prompt"
              value={assistantPrompt}
              onChange={(event) => {
                setAssistantPrompt(event.target.value);
                setErrors((prev) => ({ ...prev, assistantPrompt: undefined }));
              }}
              placeholder="Например: по матану решить номера 12–18 к четвергу"
              rows={6}
              aria-describedby={errors.assistantPrompt ? "assistant-prompt-error" : undefined}
            />
            {errors.assistantPrompt ? (
              <p className="field-error" id="assistant-prompt-error" role="alert">
                {errors.assistantPrompt}
              </p>
            ) : null}
          </>
        ) : (
          <>
            {mode === "assistant" && assistantStage === "preview" ? (
              <div className="assistant-preview-banner">
                <Sparkles size={18} />
                <div>
                  <strong>Черновик распознан Zeta AI</strong>
                  <p>Проверьте распознанные поля и отредактируйте перед сохранением в расписание.</p>
                </div>
              </div>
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

            <label className="field-label" htmlFor="description">
              Описание задания
            </label>
            <textarea
              id="description"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setErrors((prev) => ({ ...prev, description: undefined }));
              }}
              placeholder="Что нужно сделать к следующей паре?"
              rows={5}
              aria-describedby={errors.description ? "description-error" : undefined}
            />
            {errors.description ? (
              <p className="field-error" id="description-error" role="alert">
                {errors.description}
              </p>
            ) : null}

            {submitError ? (
              <p className="field-error" role="alert">
                {submitError}
              </p>
            ) : null}
          </>
        )}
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
