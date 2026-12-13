import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, ScrollView, TouchableOpacity } from "react-native";
import { DayOfWeek, HomeworkItem, SchedulePair, Subgroup, User } from "../types";
import { api } from "../services/api";
import { theme } from "../theme/colors";
import { canManageHomework } from "../lib/roles";
import {
  buildWeekDays,
  currentDayOfWeek,
  formatDayHeadingDate,
  stepDay,
  studyWeekParity,
} from "../lib/date";
import { HomeworkFormModal } from "./HomeworkFormModal";
import { ScheduleSkeleton } from "./Skeleton";

interface ScheduleScreenProps {
  user: User;
  subgroup: Subgroup;
  onSubgroupChange: (subgroup: Subgroup) => void;
  initialDate?: Date;
}

export function ScheduleScreen({
  user,
  subgroup,
  onSubgroupChange,
  initialDate,
}: ScheduleScreenProps): React.JSX.Element {
  const referenceDate = useMemo(() => initialDate ?? new Date(), [initialDate]);
  const todayDay = useMemo(() => currentDayOfWeek(referenceDate), [referenceDate]);
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(todayDay);
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [pairs, setPairs] = useState<SchedulePair[]>([]);
  const [daysWithHw, setDaysWithHw] = useState<DayOfWeek[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>("");
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedPair, setSelectedPair] = useState<SchedulePair | null>(null);
  const isMounted = useRef(true);
  const canManage = canManageHomework(user.role);

  const weekDays = useMemo(
    () => buildWeekDays(referenceDate, weekOffset),
    [referenceDate, weekOffset],
  );
  const selectedDayInfo = useMemo(
    () => weekDays.find((d) => d.key === selectedDay) ?? weekDays[0],
    [weekDays, selectedDay],
  );
  const weekParity = useMemo(
    () => studyWeekParity(weekDays[0].date),
    [weekDays],
  );
  const isTodaySelected = weekOffset === 0 && selectedDay === todayDay;

  const loadData = useCallback(async (): Promise<void> => {
    const [schedule, homeworks] = await Promise.all([
      api.getSchedule(selectedDay, subgroup, weekParity),
      api.getHomeworks(subgroup),
    ]);
    if (!isMounted.current) {
      return;
    }
    setLoadError("");
    setLoading(false);

    const approvedGroupHomeworks = homeworks.filter(
      (homework) =>
        !homework.isPersonal && (!homework.status || homework.status === "approved"),
    );
    const homeworkByPair = new Map<string, HomeworkItem>();
    for (const homework of approvedGroupHomeworks) {
      if (homework.schedulePairId) {
        homeworkByPair.set(homework.schedulePairId, homework);
      }
    }

    setPairs(
      schedule.map((pair) => {
        const homework = homeworkByPair.get(pair.id);
        return homework
          ? { ...pair, homeworkItem: homework, homework: homework.title }
          : pair;
      }),
    );
    setDaysWithHw(
      Array.from(
        new Set(
          approvedGroupHomeworks
            .filter((homework) => Boolean(homework.deadline))
            .map((homework) => homework.day),
        ),
      ),
    );
  }, [selectedDay, subgroup, weekParity]);

  const runLoadData = useCallback((): void => {
    void loadData().catch((error: unknown) => {
      if (isMounted.current) {
        setLoadError(
          error instanceof Error ? error.message : "Не удалось загрузить расписание",
        );
        setLoading(false);
      }
    });
  }, [loadData]);

  useEffect(() => {
    isMounted.current = true;
    runLoadData();
    return () => {
      isMounted.current = false;
    };
  }, [runLoadData]);

  const handleAddHomework = (pair: SchedulePair): void => {
    setSelectedPair(pair);
    setModalVisible(true);
  };

  const handleClose = (): void => {
    setModalVisible(false);
    setSelectedPair(null);
  };

  const handleSelectDay = (day: DayOfWeek): void => {
    if (day !== selectedDay) {
      setLoading(true);
      setSelectedDay(day);
    }
  };

  const handleStepWeek = (delta: -1 | 1): void => {
    setLoading(true);
    setWeekOffset((prev) => prev + delta);
  };

  const handleStepDay = (delta: -1 | 1): void => {
    const next = stepDay(selectedDay, weekOffset, delta);
    setLoading(true);
    setSelectedDay(next.day);
    setWeekOffset(next.weekOffset);
  };

  const handleResetToday = (): void => {
    if (!isTodaySelected) {
      setLoading(true);
    }
    setWeekOffset(0);
    setSelectedDay(todayDay);
  };

  const handleSaved = (): void => {
    setModalVisible(false);
    setSelectedPair(null);
    setLoading(true);
    runLoadData();
  };

  return (
    <>
      <ScrollView contentContainerStyle={styles.container}>
      {/* Шапка страницы */}
      <View style={styles.header}>
        <Text style={styles.eyebrow}>
          {user.role === "elder" ? "Староста" : "Студент"} ·{" "}
          {weekParity === "numerator" ? "Числитель" : "Знаменатель"}
        </Text>
        <Text style={styles.title}>Расписание</Text>
        <Text style={styles.subtitle}>
          Группа {user.groupName} · {user.firstName} {user.lastName ?? ""}
        </Text>
      </View>

      {/* Переключатель подгруппы (Segmented Control) */}
      <View style={styles.segmentedControl}>
        <TouchableOpacity
          style={[styles.segmentBtn, subgroup === 1 && styles.segmentBtnActive]}
          onPress={() => onSubgroupChange(1)}
          testID="subgroup-btn-1"
        >
          <Text style={[styles.segmentText, subgroup === 1 && styles.segmentTextActive]}>
            Подгруппа 1
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.segmentBtn, subgroup === 2 && styles.segmentBtnActive]}
          onPress={() => onSubgroupChange(2)}
          testID="subgroup-btn-2"
        >
          <Text style={[styles.segmentText, subgroup === 2 && styles.segmentTextActive]}>
            Подгруппа 2
          </Text>
        </TouchableOpacity>
      </View>

      {/* Навигация по неделям */}
      <View style={styles.weekNavRow}>
        <TouchableOpacity
          style={styles.navChipBtn}
          onPress={() => handleStepWeek(-1)}
          accessibilityLabel="Предыдущая неделя"
          testID="prev-week-btn"
        >
          <Text style={styles.navChipText}>← Пред. неделя</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.navChipBtn, isTodaySelected && styles.navChipBtnActive]}
          onPress={handleResetToday}
          accessibilityLabel="Сегодня"
          testID="today-btn"
        >
          <Text style={[styles.navChipText, isTodaySelected && styles.navChipTextActive]}>
            Сегодня
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.navChipBtn}
          onPress={() => handleStepWeek(1)}
          accessibilityLabel="Следующая неделя"
          testID="next-week-btn"
        >
          <Text style={styles.navChipText}>След. неделя →</Text>
        </TouchableOpacity>
      </View>

      {/* Полоса дней недели (Week Strip) с индикатором ДЗ */}
      <View style={styles.weekStrip}>
        {weekDays.map((day) => {
          const isActive = selectedDay === day.key;
          const hasHw = daysWithHw.includes(day.key);
          return (
            <TouchableOpacity
              key={day.key}
              style={[
                styles.weekDayBtn,
                day.isToday && !isActive && styles.weekDayBtnToday,
                isActive && styles.weekDayBtnActive,
              ]}
              onPress={() => handleSelectDay(day.key)}
              testID={`day-btn-${day.key}`}
            >
              <Text style={[styles.weekDayLabel, isActive && styles.weekDayLabelActive]}>
                {day.label}
              </Text>
              <Text style={[styles.weekDayDate, isActive && styles.weekDayDateActive]}>
                {day.dayNumber}
              </Text>
              {hasHw && (
                <View
                  style={[styles.hwDot, isActive && styles.hwDotActive]}
                  testID={`hw-dot-${day.key}`}
                />
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Список занятий */}
      <View style={styles.pairsSection}>
        <View style={styles.sectionHeaderRow}>
          <TouchableOpacity
            style={styles.dayStepBtn}
            onPress={() => handleStepDay(-1)}
            accessibilityLabel="Предыдущий день"
            testID="prev-day-btn"
          >
            <Text style={styles.dayStepText}>‹</Text>
          </TouchableOpacity>
          <Text style={styles.sectionHeading}>
            {selectedDayInfo.label}, {formatDayHeadingDate(selectedDayInfo.date)} ·{" "}
            {pairs.length} пары
          </Text>
          <TouchableOpacity
            style={styles.dayStepBtn}
            onPress={() => handleStepDay(1)}
            accessibilityLabel="Следующий день"
            testID="next-day-btn"
          >
            <Text style={styles.dayStepText}>›</Text>
          </TouchableOpacity>
        </View>

        {loadError ? (
          <View style={styles.emptyCard}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              {loadError}
            </Text>
          </View>
        ) : loading ? (
          <ScheduleSkeleton />
        ) : pairs.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>В этот день занятий нет</Text>
          </View>
        ) : (
          pairs.map((pair) => (
            <View key={pair.id} style={styles.lessonCard} testID="pair-card">
              {/* Колонка времени */}
              <View style={styles.timeColumn}>
                <Text style={styles.timeStart}>{pair.timeStart}</Text>
                <Text style={styles.timeEnd}>{pair.timeEnd}</Text>
              </View>

              {/* Основная часть карточки */}
              <View style={styles.lessonMain}>
                <View style={styles.lessonHeader}>
                  <Text style={styles.subjectText}>{pair.subject}</Text>
                  {pair.subgroup ? (
                    <View style={styles.subgroupPill}>
                      <Text style={styles.subgroupPillText}>Подгр. {pair.subgroup}</Text>
                    </View>
                  ) : (
                    <View style={styles.allGroupPill}>
                      <Text style={styles.allGroupPillText}>Вся группа</Text>
                    </View>
                  )}
                </View>

                <View style={styles.metaRow}>
                  <Text style={styles.metaText}>📍 {pair.classroom}</Text>
                  <Text style={styles.metaText}>👤 {pair.teacher}</Text>
                </View>

                {/* Бейдж привязанного ДЗ */}
                {pair.homework ? (
                  <View style={styles.homeworkBadge} testID="pair-homework-badge">
                    <Text style={styles.homeworkBadgeText}>
                      📝 ДЗ: {pair.homework}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.homeworkInline}>
                    <Text style={styles.homeworkInlineText}>
                      📝 Домашнее задание пока не добавлено
                    </Text>
                  </View>
                )}

                {canManage ? (
                  <TouchableOpacity
                    style={styles.addHomeworkButton}
                    onPress={() => handleAddHomework(pair)}
                    testID={`add-homework-${pair.id}`}
                  >
                    <Text style={styles.addHomeworkButtonText}>+ ДЗ</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          ))
        )}
      </View>
      </ScrollView>

      {modalVisible && (
        <HomeworkFormModal
          pair={selectedPair}
          defaultSubgroup={subgroup}
          onClose={handleClose}
          onSaved={handleSaved}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingTop: 54,
    backgroundColor: theme.colors.background,
    paddingBottom: 24,
  },
  header: {
    marginBottom: 16,
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: "700",
    color: theme.colors.primary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: theme.colors.foreground,
    marginTop: 2,
  },
  subtitle: {
    fontSize: 13,
    color: theme.colors.muted,
    marginTop: 2,
  },
  segmentedControl: {
    flexDirection: "row",
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: theme.radii.md,
    padding: 3,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: "center",
    borderRadius: theme.radii.sm,
  },
  segmentBtnActive: {
    backgroundColor: theme.colors.surface,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "600",
    color: theme.colors.muted,
  },
  segmentTextActive: {
    color: theme.colors.primary,
  },
  weekNavRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  navChipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radii.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  navChipBtnActive: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primary,
  },
  navChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: theme.colors.mutedStrong,
  },
  navChipTextActive: {
    color: theme.colors.primary,
  },
  weekStrip: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 20,
    gap: 4,
  },
  weekDayBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: theme.radii.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    minHeight: 56,
    justifyContent: "center",
  },
  weekDayBtnToday: {
    borderColor: theme.colors.primary,
  },
  weekDayBtnActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  weekDayLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: theme.colors.muted,
  },
  weekDayLabelActive: {
    color: "#ffffff",
  },
  weekDayDate: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.foreground,
    marginTop: 2,
  },
  weekDayDateActive: {
    color: "#ffffff",
  },
  hwDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: theme.colors.primary,
    marginTop: 3,
  },
  hwDotActive: {
    backgroundColor: "#ffffff",
  },
  pairsSection: {
    marginBottom: 16,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    gap: 8,
  },
  dayStepBtn: {
    width: 28,
    height: 28,
    borderRadius: theme.radii.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  dayStepText: {
    fontSize: 16,
    fontWeight: "700",
    color: theme.colors.mutedStrong,
    lineHeight: 18,
  },
  sectionHeading: {
    flex: 1,
    textAlign: "center",
    fontSize: 13,
    fontWeight: "700",
    color: theme.colors.mutedStrong,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  lessonCard: {
    flexDirection: "row",
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  timeColumn: {
    width: 54,
    marginRight: 10,
    justifyContent: "center",
    alignItems: "center",
    borderRightWidth: 1,
    borderRightColor: theme.colors.borderSoft,
    paddingRight: 6,
  },
  timeStart: {
    fontSize: 12,
    fontWeight: "700",
    color: theme.colors.foreground,
  },
  timeEnd: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 2,
  },
  lessonMain: {
    flex: 1,
    justifyContent: "center",
  },
  lessonHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 6,
  },
  subjectText: {
    fontSize: 13,
    fontWeight: "700",
    color: theme.colors.foreground,
    flex: 1,
  },
  subgroupPill: {
    backgroundColor: theme.colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.radii.full,
  },
  subgroupPillText: {
    fontSize: 10,
    fontWeight: "600",
    color: theme.colors.primary,
  },
  allGroupPill: {
    backgroundColor: theme.colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.radii.full,
  },
  allGroupPillText: {
    fontSize: 10,
    fontWeight: "500",
    color: theme.colors.muted,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 4,
    marginBottom: 8,
  },
  metaText: {
    fontSize: 12,
    color: theme.colors.muted,
  },
  homeworkBadge: {
    backgroundColor: theme.colors.primarySoft,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: theme.radii.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
  },
  homeworkBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    color: theme.colors.primary,
  },
  homeworkInline: {
    backgroundColor: theme.colors.surfaceMuted,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: theme.radii.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
  },
  homeworkInlineText: {
    fontSize: 11,
    color: theme.colors.mutedStrong,
  },
  addHomeworkButton: {
    alignSelf: "flex-start",
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radii.sm,
    backgroundColor: theme.colors.primarySoft,
    borderWidth: 1,
    borderColor: theme.colors.primary,
  },
  addHomeworkButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: theme.colors.primary,
  },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.md,
    padding: 24,
    alignItems: "center",
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  emptyText: {
    fontSize: 13,
    color: theme.colors.muted,
  },
  errorText: {
    fontSize: 13,
    color: theme.colors.danger,
    textAlign: "center",
  },
});
