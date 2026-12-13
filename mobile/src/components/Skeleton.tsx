import React from "react";
import { DimensionValue, StyleSheet, View } from "react-native";
import { theme } from "../theme/colors";

interface SkeletonBlockProps {
  width: DimensionValue;
  height: number;
  borderRadius?: number;
}

/** Reusable placeholder bar styled with theme surface tokens. */
export function SkeletonBlock({
  width,
  height,
  borderRadius = theme.radii.sm,
}: SkeletonBlockProps): React.JSX.Element {
  return (
    <View
      style={[
        styles.block,
        {
          width,
          height,
          borderRadius,
        },
      ]}
    />
  );
}

interface SkeletonListProps {
  count?: number;
}

/** Proportionally sized skeleton matching ScheduleScreen lesson cards. */
export function ScheduleSkeleton({ count = 3 }: SkeletonListProps): React.JSX.Element {
  return (
    <View testID="schedule-skeleton" accessibilityLabel="Загрузка расписания">
      {Array.from({ length: count }, (_, idx) => (
        <View
          key={idx}
          style={styles.lessonCard}
          testID="schedule-skeleton-card"
        >
          <View style={styles.timeColumn}>
            <SkeletonBlock width={38} height={14} borderRadius={theme.radii.xs} />
            <SkeletonBlock width={34} height={12} borderRadius={theme.radii.xs} />
          </View>
          <View style={styles.lessonMain}>
            <View style={styles.lessonHeader}>
              <SkeletonBlock width="62%" height={16} />
              <SkeletonBlock width={60} height={18} borderRadius={theme.radii.full} />
            </View>
            <View style={styles.metaRow}>
              <SkeletonBlock width={72} height={12} />
              <SkeletonBlock width={104} height={12} />
            </View>
            <SkeletonBlock width="100%" height={26} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Proportionally sized skeleton matching HomeworkScreen task cards. */
export function HomeworkSkeleton({ count = 3 }: SkeletonListProps): React.JSX.Element {
  return (
    <View
      style={styles.hwList}
      testID="homework-skeleton"
      accessibilityLabel="Загрузка заданий"
    >
      {Array.from({ length: count }, (_, idx) => (
        <View
          key={idx}
          style={styles.hwCard}
          testID="homework-skeleton-card"
        >
          <View style={styles.hwTopRow}>
            <SkeletonBlock width="42%" height={14} />
            <SkeletonBlock width={54} height={18} />
          </View>
          <SkeletonBlock width="78%" height={18} />
          <View style={styles.hwDescGroup}>
            <SkeletonBlock width="100%" height={13} />
            <SkeletonBlock width="68%" height={13} />
          </View>
          <View style={styles.hwFooter}>
            <SkeletonBlock width={128} height={14} />
            <SkeletonBlock width={28} height={18} borderRadius={theme.radii.xs} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    backgroundColor: theme.colors.surfaceMuted,
  },
  lessonCard: {
    flexDirection: "row",
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  timeColumn: {
    width: 54,
    marginRight: 10,
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    borderRightWidth: 1,
    borderRightColor: theme.colors.borderSoft,
    paddingRight: 6,
  },
  lessonMain: {
    flex: 1,
    justifyContent: "center",
    gap: 8,
  },
  lessonHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 6,
  },
  metaRow: {
    flexDirection: "row",
    gap: 12,
  },
  hwList: {
    gap: 12,
  },
  hwCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 8,
  },
  hwTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  hwDescGroup: {
    gap: 6,
    marginBottom: 4,
  },
  hwFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderSoft,
    paddingTop: 10,
  },
});
