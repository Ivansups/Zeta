"use client";

import { ArrowLeft, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import type { ApiHomeworkPreview } from "@/lib/api";
import type { HomeworkDraft, Lesson, Subgroup } from "@/lib/types";

type HomeworkEditorProps = {
  open: boolean;
  lessons: Lesson[];
  initialMode?: "form" | "assistant";
  initialData?: {
    id?: string;
    lessonId?: string;
    subgroup?: Subgroup | "all";
    description?: string;
    dueDate?: string;
  } | null;
  onClose: () => void;
  onSave: (draft: HomeworkDraft) => Promise<void> | void;
  onDelete?: (homeworkId: string) => Promise<void> | void;
  onParse?: (text: string) => Promise<ApiHomeworkPreview>;
};

function HomeworkEditorForm({
  lessons,
  initialMode = "form",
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
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const defaultLesson =
    lessons.find((lesson) => lesson.id === initialData?.lessonId) ?? lessons[0];

  const [lessonId, setLessonId] = useState(initialData?.lessonId ?? defaultLesson?.id ?? "");
  const [subgroup, setSubgroup] = useState<Subgroup | "all">(
    initialData?.subgroup ?? defaultLesson?.subgroup ?? "all",
  );
  const [dueDate, setDueDate] = useState(
    initialData?.dueDate ?? defaultLesson?.date ?? "",
  );
  const [description, setDescription] = useState(initialData?.description ?? "");
  const [errors, setErrors] = useState<{
    description?: string;
    dueDate?: string;
    assistantPrompt?: string;
  }>({});

  const selectedLesson = lessons.find((lesson) => lesson.id === lessonId) ?? lessons[0];

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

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

    if (!dueDate.trim()) {
      newErrors.dueDate = "Укажите дату сдачи";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setSaving(true);
    setSubmitError("");
    try {
      await onSave({
        ...(initialData?.id ? { id: initialData.id } : {}),
        lessonId,
        subgroup,
        dueDate: dueDate.trim() || selectedLesson?.date || "",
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
    if (!confirmingDelete) {
      setConfirmingDelete(true);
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
            : "Новое задание"
      }
      title={
        mode === "assistant"
          ? assistantStage === "preview"
            ? "Предпросмотр черновика"
            : "Черновик с Zeta AI"
          : isEdit
            ? "Редактировать ДЗ"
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
                {confirmingDelete ? "Удалить безвозвратно" : "Удалить"}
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
          <button className="button button-primary" type="submit" form="homework-form" disabled={saving}>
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
                options={lessons.map((lesson) => ({
                  value: lesson.id,
                  label: `${lesson.subject} (${lesson.kind})`,
                }))}
                onChange={(value) => handleLessonChange(value)}
              />
              <p className="picker-caption">
                {selectedLesson
                  ? `${selectedLesson.dayLabel} · ${selectedLesson.time}–${selectedLesson.endTime}`
                  : "Нет пар для привязки задания"}
              </p>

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

              <label className="field-label" htmlFor="dueDate">
                Дата сдачи
              </label>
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

export function HomeworkEditor({
  open,
  lessons,
  initialMode,
  initialData,
  onClose,
  onSave,
  onDelete,
  onParse,
}: HomeworkEditorProps): React.JSX.Element | null {
  if (!open) {
    return null;
  }

  const key = `${initialMode ?? "form"}-${initialData?.id ?? "new"}-${initialData?.lessonId ?? "default"}`;

  return (
    <HomeworkEditorForm
      key={key}
      lessons={lessons}
      initialMode={initialMode}
      initialData={initialData}
      onClose={onClose}
      onSave={onSave}
      onDelete={onDelete}
      onParse={onParse}
    />
  );
}
