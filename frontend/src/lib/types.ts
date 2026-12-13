export type Subgroup = 1 | 2;

export type LessonKind =
  | "Лекция"
  | "Практика"
  | "Лабораторная"
  | "Семинар"
  | "Занятие";

export type Homework = {
  id: string;
  description: string;
  dueDate?: string;
  subgroup?: Subgroup | "all";
  isPersonal?: boolean;
};

export type Lesson = {
  id: string;
  date: string;
  dayLabel: string;
  time: string;
  endTime: string;
  subject: string;
  teacher: string;
  location: string;
  kind: LessonKind;
  subgroup: Subgroup | "all";
  accent: "blue" | "green" | "coral" | "violet";
  homework?: Homework;
};

export type HomeworkDraft = {
  id?: string;
  lessonId: string;
  lessonDate?: string | null;
  subject?: string;
  subgroup?: Subgroup | "all";
  description: string;
  dueDate?: string | null;
  noDeadline?: boolean;
  isPersonal?: boolean;
  targetType?: "all" | "subgroup" | "custom";
  participantIds?: string[];
};

export type Student = {
  id: string;
  name: string;
  initials: string;
  subgroup: Subgroup;
  role: "Староста" | "Зам старосты" | "Студент";
  color: "blue" | "green" | "coral" | "violet";
};
