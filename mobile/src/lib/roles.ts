import type { Role } from "../types";

const HOMEWORK_EDITOR_ROLES: readonly Role[] = ["elder", "helper", "admin"];

/**
 * Homework is created and edited by the group elder and their helpers.
 * The backend enforces the same rule.
 */
export function canManageHomework(role: Role): boolean {
  return HOMEWORK_EDITOR_ROLES.includes(role);
}
