import type { HomeworkItem, Role, User } from "../types";

const HOMEWORK_EDITOR_ROLES: readonly Role[] = ["elder", "helper", "admin"];

/**
 * Group homework is created and edited by the group elder, helpers, or admin.
 * The backend enforces the same rule.
 */
export function canManageHomework(role: Role): boolean {
  return HOMEWORK_EDITOR_ROLES.includes(role);
}

/**
 * Everyone except read-only curators can create personal tasks.
 */
export function canCreatePersonalHomework(role: Role): boolean {
  return role !== "curator";
}

/**
 * Managers can edit group homework; authors can edit their own tasks.
 */
export function canEditHomeworkItem(user: User, homework: HomeworkItem): boolean {
  if (canManageHomework(user.role)) {
    return true;
  }
  return Boolean(homework.createdById && homework.createdById === user.id);
}
