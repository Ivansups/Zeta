import React, { useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  buildDateOptions,
  formatDateLabel,
  toDateInput,
  toDeadlineIso,
  toIsoDate,
} from "../lib/date";
import { api } from "../services/api";
import { theme } from "../theme/colors";
import type { HomeworkItem, HomeworkPayload, SchedulePair, Subgroup } from "../types";

const DATE_OPTIONS_COUNT = 7;

const SUBGROUP_OPTIONS: { value: Subgroup | null; label: string }[] = [
  { value: null, label: "Вся группа" },
  { value: 1, label: "Подгруппа 1" },
  { value: 2, label: "Подгруппа 2" },
];

export interface HomeworkFormModalProps {
  pair?: SchedulePair | null;
  homework?: HomeworkItem | null;
  defaultSubgroup?: Subgroup;
  forcePersonal?: boolean;
  lockPersonal?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/** Modal form for creating or editing group and personal homework tasks. */
export function HomeworkFormModal({
  pair,
  homework,
  defaultSubgroup,
  forcePersonal = false,
  lockPersonal = false,
  onClose,
  onSaved,
}: HomeworkFormModalProps): React.JSX.Element {
  const initialDate = homework ? toDateInput(homework.deadline) : toIsoDate(new Date());
  const [noDeadline, setNoDeadline] = useState(
    Boolean(homework && initialDate === null),
  );
  const [deadlineDate, setDeadlineDate] = useState(
    initialDate ?? toIsoDate(new Date()),
  );
  const [isPersonal, setIsPersonal] = useState(
    Boolean(forcePersonal || homework?.isPersonal),
  );
  const [title, setTitle] = useState(homework?.title ?? "");
  const [description, setDescription] = useState(homework?.description ?? "");
  const [subject, setSubject] = useState(homework?.subject ?? pair?.subject ?? "");
  const [dateOptions, setDateOptions] = useState<string[]>(() => {
    const options = buildDateOptions(new Date(), DATE_OPTIONS_COUNT);
    if (initialDate && !options.includes(initialDate)) {
      options.unshift(initialDate);
    }
    return options;
  });
  const [subgroup, setSubgroup] = useState<Subgroup | null>(
    homework ? homework.subgroup ?? null : pair?.subgroup ?? defaultSubgroup ?? null,
  );
  const [errors, setErrors] = useState<{ title?: string; description?: string }>({});
  const [submitError, setSubmitError] = useState("");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  async function handleAnalyzeWithAi(): Promise<void> {
    const raw = description.trim();
    if (!raw) {
      setErrors((current) => ({
        ...current,
        description: "Введите текст задания для анализа AI",
      }));
      return;
    }

    setParsing(true);
    setSubmitError("");
    try {
      const parsed = await api.parseHomework(raw);
      setDescription(parsed.description || raw);
      if (parsed.subject.trim() && !pair) {
        setSubject(parsed.subject.trim());
      }
      if (!title.trim()) {
        setTitle(parsed.subject.trim() || "Домашнее задание");
      }
      if (parsed.subgroup === 1 || parsed.subgroup === 2) {
        setSubgroup(parsed.subgroup);
      }
      if (parsed.deadline) {
        const nextDate = parsed.deadline.slice(0, 10);
        setDeadlineDate(nextDate);
        setNoDeadline(false);
        setDateOptions((prev) => (prev.includes(nextDate) ? prev : [nextDate, ...prev]));
      }
      setErrors({});
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Не удалось проанализировать текст",
      );
    } finally {
      setParsing(false);
    }
  }

  async function handleSubmit(): Promise<void> {
    const nextErrors: { title?: string; description?: string } = {};
    if (!title.trim()) {
      nextErrors.title = "Укажите тему задания";
    }
    if (!description.trim()) {
      nextErrors.description = "Добавьте описание задания";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    const effectivePersonal = forcePersonal || isPersonal;
    const payload: HomeworkPayload = {
      title: title.trim(),
      description: description.trim(),
      deadline: noDeadline ? null : toDeadlineIso(deadlineDate),
      subgroup,
      subject: subject.trim() || undefined,
      schedule_pair_id: effectivePersonal
        ? undefined
        : pair?.id ?? homework?.schedulePairId,
      is_personal: effectivePersonal,
    };

    setSaving(true);
    setSubmitError("");
    try {
      if (homework) {
        await api.updateHomework(homework.id, payload);
      } else {
        await api.createHomework(payload);
      }
      onSaved();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Не удалось сохранить задание",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!homework) {
      return;
    }
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }

    setSaving(true);
    setSubmitError("");
    try {
      await api.deleteHomework(homework.id);
      onSaved();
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
      animationType="slide"
      transparent
      visible
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet} testID="homework-form-modal">
          <Text style={styles.eyebrow}>
            {homework
              ? "Редактирование"
              : forcePersonal || isPersonal
                ? "Личная задача"
                : "Новое задание"}
          </Text>
          <Text style={styles.title}>{pair?.subject || subject || "Домашнее задание"}</Text>

          <ScrollView contentContainerStyle={styles.form}>
            {!forcePersonal && !lockPersonal && !pair ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Личная задача (только для меня)"
                accessibilityState={{ selected: isPersonal }}
                onPress={() => setIsPersonal((prev) => !prev)}
                style={[styles.chip, isPersonal && styles.chipSelected]}
              >
                <Text style={[styles.chipText, isPersonal && styles.chipTextSelected]}>
                  Личная задача (только для меня)
                </Text>
              </Pressable>
            ) : null}

            <Text style={styles.label}>Предмет</Text>
            <TextInput
              accessibilityLabel="Предмет"
              value={subject}
              onChangeText={(value) => {
                setSubject(value);
                setSubmitError("");
              }}
              placeholder="Например: Математический анализ"
              placeholderTextColor={theme.colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Тема</Text>
            <TextInput
              accessibilityLabel="Тема задания"
              value={title}
              onChangeText={(value) => {
                setTitle(value);
                setErrors((current) => ({ ...current, title: undefined }));
                setSubmitError("");
              }}
              placeholder="Например: Лабораторная работа № 3"
              placeholderTextColor={theme.colors.muted}
              style={styles.input}
            />
            {errors.title ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {errors.title}
              </Text>
            ) : null}

            <View style={styles.descriptionHeader}>
              <Text style={[styles.label, { marginTop: 0 }]}>Описание</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: saving || parsing }}
                disabled={saving || parsing}
                onPress={handleAnalyzeWithAi}
                style={styles.aiButton}
              >
                {parsing ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} />
                ) : (
                  <Text style={styles.aiButtonText}>Улучшить с AI</Text>
                )}
              </Pressable>
            </View>
            <TextInput
              accessibilityLabel="Описание задания"
              multiline
              value={description}
              onChangeText={(value) => {
                setDescription(value);
                setErrors((current) => ({ ...current, description: undefined }));
                setSubmitError("");
              }}
              placeholder="Что нужно сделать и как сдать"
              placeholderTextColor={theme.colors.muted}
              style={[styles.input, styles.multilineInput]}
              textAlignVertical="top"
            />
            {errors.description ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {errors.description}
              </Text>
            ) : null}

            <Text style={styles.label}>Подгруппа</Text>
            <View style={styles.chipRow}>
              {SUBGROUP_OPTIONS.map((option) => {
                const selected = option.value === subgroup;
                return (
                  <Pressable
                    key={option.label}
                    accessibilityRole="button"
                    accessibilityLabel={option.label}
                    accessibilityState={{ selected }}
                    onPress={() => setSubgroup(option.value)}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Срок сдачи</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              <Pressable
                testID="date-option-none"
                accessibilityRole="button"
                accessibilityLabel="Без дедлайна"
                accessibilityState={{ selected: noDeadline }}
                onPress={() => setNoDeadline(true)}
                style={[styles.chip, noDeadline && styles.chipSelected]}
              >
                <Text style={[styles.chipText, noDeadline && styles.chipTextSelected]}>
                  Без дедлайна
                </Text>
              </Pressable>
              {dateOptions.map((option) => {
                const selected = !noDeadline && option === deadlineDate;
                return (
                  <Pressable
                    key={option}
                    testID={`date-option-${option}`}
                    accessibilityRole="button"
                    accessibilityLabel={formatDateLabel(option)}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setNoDeadline(false);
                      setDeadlineDate(option);
                    }}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {formatDateLabel(option)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {submitError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {submitError}
              </Text>
            ) : null}
          </ScrollView>

          {homework ? (
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={handleDelete}
              style={styles.deleteButton}
            >
              <Text style={styles.deleteButtonText}>
                {confirmingDelete ? "Подтвердить удаление" : "Удалить задание"}
              </Text>
            </Pressable>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={onClose}
              style={[styles.button, styles.secondaryButton]}
            >
              <Text style={styles.secondaryButtonText}>Отмена</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              onPress={handleSubmit}
              style={[styles.button, styles.primaryButton]}
            >
              {saving ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.primaryButtonText}>Сохранить</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(15, 23, 42, 0.45)",
  },
  sheet: {
    maxHeight: "92%",
    borderTopLeftRadius: theme.radii.xl,
    borderTopRightRadius: theme.radii.xl,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: theme.colors.primary,
  },
  title: {
    marginTop: 4,
    fontSize: 20,
    fontWeight: "700",
    color: theme.colors.foreground,
  },
  form: {
    gap: 8,
    paddingVertical: 16,
  },
  label: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: theme.colors.mutedStrong,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface,
  },
  multilineInput: {
    minHeight: 110,
  },
  chipRow: {
    flexDirection: "row",
    gap: 8,
    paddingRight: 8,
  },
  chip: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radii.full,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: theme.colors.surfaceMuted,
  },
  chipSelected: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primary,
  },
  chipText: {
    fontSize: 13,
    color: theme.colors.foreground,
  },
  chipTextSelected: {
    fontWeight: "600",
    color: "#ffffff",
  },
  error: {
    fontSize: 13,
    color: theme.colors.danger,
  },
  descriptionHeader: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  aiButton: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radii.full,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.surfaceMuted,
    justifyContent: "center",
    alignItems: "center",
  },
  aiButtonText: {
    fontSize: 13,
    fontWeight: "600",
    color: theme.colors.primary,
  },
  deleteButton: {
    alignItems: "center",
    borderRadius: theme.radii.md,
    paddingVertical: 12,
    marginBottom: 10,
    backgroundColor: theme.colors.dangerSoft,
  },
  deleteButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.danger,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  button: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radii.md,
    paddingVertical: 13,
    minHeight: 46,
  },
  secondaryButton: {
    backgroundColor: theme.colors.surfaceMuted,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: "600",
    color: theme.colors.mutedStrong,
  },
  primaryButton: {
    backgroundColor: theme.colors.primary,
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#ffffff",
  },
});
