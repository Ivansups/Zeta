import { BookOpen, GraduationCap, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { memo } from "react";

import { HomeworkDescription } from "@/components/homework-description";
import type { Lesson } from "@/lib/types";

export type LessonCardProps = {
  lesson: Lesson;
  focused?: boolean;
  canManage?: boolean;
  onAddHomework?: (lesson: Lesson) => void;
  onEditHomework?: (lesson: Lesson) => void;
  onViewHomework?: (lesson: Lesson) => void;
  onEditPair?: (lesson: Lesson) => void;
  onDeletePair?: (lesson: Lesson) => void;
};

export const LessonCard = memo(function LessonCard({
  lesson,
  focused = false,
  canManage = false,
  onAddHomework,
  onEditHomework,
  onViewHomework,
  onEditPair,
  onDeletePair,
}: LessonCardProps): React.JSX.Element {
  return (
    <article
      className={`lesson-card accent-${lesson.accent}${focused ? " is-focused" : ""}`}
      id={`lesson-${lesson.id}`}
      data-focused={focused ? "true" : undefined}
    >
      <div className="lesson-time">
        <strong>{lesson.time}</strong>
        <span>{lesson.endTime}</span>
      </div>
      <div className="lesson-main">
        <div className="lesson-heading">
          <div>
            <span className="lesson-kind">{lesson.kind}</span>
            <h3>{lesson.subject}</h3>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            {lesson.subgroup === "all" ? (
              <span className="quiet-badge">Вся группа</span>
            ) : (
              <span className="quiet-badge">Подгруппа {lesson.subgroup}</span>
            )}
            {canManage && onEditPair ? (
              <button
                type="button"
                className="icon-button"
                onClick={() => onEditPair(lesson)}
                aria-label={`Редактировать пару ${lesson.subject}`}
                style={{ padding: "4px", background: "none", border: "none", cursor: "pointer", color: "var(--muted, #64748b)" }}
                title="Редактировать пару"
              >
                <Pencil size={14} />
              </button>
            ) : null}
            {canManage && onDeletePair ? (
              <button
                type="button"
                className="icon-button"
                onClick={() => onDeletePair(lesson)}
                aria-label={`Удалить пару ${lesson.subject}`}
                style={{ padding: "4px", background: "none", border: "none", cursor: "pointer", color: "var(--danger, #ef4444)" }}
                title="Удалить пару"
              >
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
        </div>
        <p className="lesson-meta">
          <span>
            <MapPin size={14} strokeWidth={1.8} />
            {lesson.location}
          </span>
          <span>
            <GraduationCap size={14} strokeWidth={1.8} />
            {lesson.teacher}
          </span>
        </p>
        {lesson.homework ? (
          <div className="homework-inline">
            <BookOpen size={16} strokeWidth={1.8} />
            <div className="homework-inline-body">
              <div className="homework-inline-header">
                <strong>Домашнее задание</strong>
                <div className="homework-inline-actions">
                  {onViewHomework ? (
                    <button
                      className="homework-edit-btn"
                      type="button"
                      onClick={() => onViewHomework(lesson)}
                      aria-label={`Открыть задание ${lesson.subject}`}
                    >
                      Открыть
                    </button>
                  ) : null}
                  {canManage && onEditHomework ? (
                    <button
                      className="homework-edit-btn"
                      type="button"
                      onClick={() => onEditHomework(lesson)}
                      aria-label={`Изменить задание для ${lesson.subject}`}
                    >
                      Изменить
                    </button>
                  ) : null}
                </div>
              </div>
              <HomeworkDescription text={lesson.homework.description} />
            </div>
          </div>
        ) : (
          <div className="lesson-homework-empty">
            <p className="no-homework">Домашнего задания пока нет</p>
            {canManage && onAddHomework ? (
              <button
                className="lesson-add-hw-btn"
                type="button"
                onClick={() => onAddHomework(lesson)}
                aria-label={`Добавить ДЗ к ${lesson.subject}`}
              >
                <Plus size={14} strokeWidth={2} />
                Добавить ДЗ
              </button>
            ) : null}
          </div>
        )}
      </div>
    </article>
  );
});
