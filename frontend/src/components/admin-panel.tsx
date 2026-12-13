"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/components/ui/toast";
import { useUser } from "@/components/user-provider";
import {
  api,
  type ApiGroup,
  type ApiGroupAdminSummary,
  type ApiInvite,
  type ApiUser,
} from "@/lib/api";
import {
  toAbsoluteInviteUrl,
  toBotInviteUrl,
  toMiniAppInviteUrl,
} from "@/lib/invite-link";
import type { Student, Subgroup } from "@/lib/types";

import { AllGroupsCard } from "./admin/all-groups-card";
import { CreateGroupCard } from "./admin/create-group-card";
import { InviteCard, type InvitationLink } from "./admin/invite-card";
import { StudentsList } from "./admin/students-list";

type Tab = "invites" | "students" | "create_group" | "all_groups";

type RoleKind = "helper" | "curator";

type SubgroupInvitation = InvitationLink & { subgroup: Subgroup };

const ROLE_CARDS: ReadonlyArray<{
  role: RoleKind;
  title: string;
  description: string;
}> = [
  {
    role: "helper",
    title: "Зам старосты",
    description: "Ссылка для назначения заместителя старосты",
  },
  {
    role: "curator",
    title: "Куратор",
    description: "Ссылка для закрепления куратора со старшего курса",
  },
];

function roleTitle(role: RoleKind): string {
  return ROLE_CARDS.find((card) => card.role === role)?.title ?? role;
}

function activeRoleInvite(invite: ApiInvite | undefined): InvitationLink {
  return {
    link: null,
    id: invite?.id,
    expiresAt: invite?.expires_at ?? null,
  };
}

const COLORS = ["blue", "green", "coral", "violet"] as const;

function toStudent(user: ApiUser, index: number): Student {
  const name = user.display_name || user.username || `ID ${user.telegram_id}`;
  const roleName: Student["role"] =
    user.role === "elder"
      ? "Староста"
      : user.role === "helper"
        ? "Зам старосты"
        : "Студент";

  return {
    id: user.id,
    name,
    initials: name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join(""),
    subgroup: (user.subgroup_number as Subgroup) || 1,
    role: roleName,
    color: COLORS[index % COLORS.length],
  };
}

function isActiveInvite(invite: ApiInvite): boolean {
  if (invite.is_revoked) {
    return false;
  }
  return new Date(invite.expires_at).getTime() > Date.now();
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Continue with the selection-based fallback for restricted webviews.
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export function AdminPanel(): React.JSX.Element {
  const { user: currentUser, reload } = useUser();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<Tab>("invites");
  const [invitations, setInvitations] = useState<SubgroupInvitation[]>([
    { subgroup: 1, link: null },
    { subgroup: 2, link: null },
  ]);
  const [inviteIds, setInviteIds] = useState<ReadonlyMap<Subgroup, string>>(new Map());
  const [roleInvitations, setRoleInvitations] = useState<
    Record<RoleKind, InvitationLink>
  >({
    helper: { link: null },
    curator: { link: null },
  });
  const [roleInviteIds, setRoleInviteIds] = useState<ReadonlyMap<RoleKind, string>>(
    new Map(),
  );
  const [students, setStudents] = useState<Student[]>([]);
  const [studentRoles, setStudentRoles] = useState<ReadonlyMap<string, Student["role"]>>(
    new Map(),
  );
  const [canManage, setCanManage] = useState(false);
  const [adminGroups, setAdminGroups] = useState<ApiGroupAdminSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [helperGroups, setHelperGroups] = useState<ApiGroup[]>([]);
  const contextCacheRef = useRef<{ invites: ApiInvite[]; users: ApiUser[] } | null>(null);

  const applyGroupContext = useCallback(
    (groupId: string | null, remoteInvites: ApiInvite[], remoteUsers: ApiUser[]): void => {
      // Admins see every group; the panel always works in one group context.
      // Revoked and expired links must never be presented as active.
      const activeInvites = remoteInvites.filter(isActiveInvite);
      const scopedInvites = groupId
        ? activeInvites.filter((invite) => invite.group_id === groupId)
        : activeInvites;
      const scopedUsers = groupId
        ? remoteUsers.filter((user) => user.group_id === groupId)
        : remoteUsers;

      setInvitations((current) =>
        current.map((invitation) => {
          const found = scopedInvites.find(
            (invite) => invite.subgroup_number === invitation.subgroup,
          );
          return {
            subgroup: invitation.subgroup,
            link: null,
            id: found?.id,
            expiresAt: found?.expires_at ?? null,
          };
        }),
      );
      const subgroupMap = new Map<Subgroup, string>();
      for (const invite of scopedInvites) {
        if (
          (invite.subgroup_number === 1 || invite.subgroup_number === 2) &&
          !subgroupMap.has(invite.subgroup_number as Subgroup)
        ) {
          subgroupMap.set(invite.subgroup_number as Subgroup, invite.id);
        }
      }
      setInviteIds(subgroupMap);

      const roleInvites = scopedInvites.filter(
        (invite) => invite.role === "helper" || invite.role === "curator",
      );
      setRoleInvitations({
        helper: activeRoleInvite(roleInvites.find((invite) => invite.role === "helper")),
        curator: activeRoleInvite(
          roleInvites.find((invite) => invite.role === "curator"),
        ),
      });
      const roleMap = new Map<RoleKind, string>();
      for (const invite of roleInvites) {
        const role = invite.role as RoleKind;
        if (!roleMap.has(role)) {
          roleMap.set(role, invite.id);
        }
      }
      setRoleInviteIds(roleMap);

      const mapped = scopedUsers.map(toStudent);
      setStudents(mapped);
      setStudentRoles(new Map(mapped.map((student) => [student.id, student.role])));
    },
    [],
  );

  const loadGroupContext = useCallback(
    async (
      groupId: string | null,
      options?: { signal?: AbortSignal; forceRefresh?: boolean },
    ): Promise<void> => {
      if (!options?.forceRefresh && contextCacheRef.current) {
        applyGroupContext(
          groupId,
          contextCacheRef.current.invites,
          contextCacheRef.current.users,
        );
        return;
      }

      const [remoteInvites, remoteUsers] = await Promise.all([
        api.listInvites({ signal: options?.signal }).catch(() => [] as ApiInvite[]),
        api.listUsers({ signal: options?.signal }).catch(() => [] as ApiUser[]),
      ]);
      if (options?.signal?.aborted) {
        return;
      }

      contextCacheRef.current = { invites: remoteInvites, users: remoteUsers };
      applyGroupContext(groupId, remoteInvites, remoteUsers);
    },
    [applyGroupContext],
  );

  useEffect(() => {
    if (!currentUser) return;
    const controller = new AbortController();

    async function loadData(): Promise<void> {
      if (!currentUser) return;
      const urlTab =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("tab")
          : null;

      if (currentUser.role === "admin") {
        setCanManage(true);
        setActiveTab(urlTab === "create_group" ? "create_group" : "all_groups");
        const [groups] = await Promise.all([
          api
            .listAdminGroups({ signal: controller.signal })
            .catch(() => [] as ApiGroupAdminSummary[]),
          loadGroupContext(null, { signal: controller.signal, forceRefresh: true }),
        ]);
        if (!controller.signal.aborted) {
          setAdminGroups(groups);
        }
        return;
      }

      if (!currentUser.group_id) {
        setActiveTab("create_group");
        return;
      }
      setActiveTab("invites");

      if (currentUser.role === "helper") {
        const myHelpers = await api
          .listMyHelperGroups({ signal: controller.signal })
          .catch(() => [] as ApiGroup[]);
        if (!controller.signal.aborted) {
          setHelperGroups(myHelpers);
        }
      }

      if (currentUser.role !== "elder") {
        return;
      }
      setCanManage(true);
      await loadGroupContext(currentUser.group_id, {
        signal: controller.signal,
        forceRefresh: true,
      });
    }

    void loadData();
    return () => {
      controller.abort();
    };
  }, [currentUser, loadGroupContext]);

  const showCreateGroupTab = !currentUser?.group_id || currentUser?.role === "admin";

  function resolveAdminGroupId(): string | undefined {
    return currentUser?.role === "admin"
      ? selectedGroupId ?? currentUser?.group_id ?? undefined
      : undefined;
  }

  function inviteLinks(invite: ApiInvite): {
    link: string;
    botLink: string | null;
    miniAppLink: string | null;
  } {
    const link = toAbsoluteInviteUrl(invite.invite_url, window.location.origin);
    const botUsername = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ?? "";
    return {
      link,
      botLink: toBotInviteUrl(link, botUsername),
      miniAppLink: toMiniAppInviteUrl(
        link,
        botUsername,
        process.env.NEXT_PUBLIC_TELEGRAM_MINI_APP_NAME ?? "",
      ),
    };
  }

  async function createInvitation(subgroup: Subgroup): Promise<void> {
    try {
      const invite = await api.createStudentInvite(subgroup, resolveAdminGroupId());
      setInvitations((current) =>
        current.map((item) =>
          item.subgroup === subgroup
            ? { ...item, ...inviteLinks(invite), expiresAt: invite.expires_at }
            : item,
        ),
      );
      setInviteIds((current) => new Map(current).set(subgroup, invite.id));
      showToast(`Ссылка для подгруппы ${subgroup} создана`);
    } catch {
      showToast("Не удалось создать ссылку. Попробуй позже.");
    }
  }

  async function createRoleInvitation(role: RoleKind): Promise<void> {
    try {
      const invite = await api.createRoleInvite(role, resolveAdminGroupId());
      setRoleInvitations((current) => ({
        ...current,
        [role]: { ...inviteLinks(invite), expiresAt: invite.expires_at },
      }));
      setRoleInviteIds((current) => new Map(current).set(role, invite.id));
      showToast(`Ссылка для роли «${roleTitle(role)}» создана`);
    } catch {
      showToast("Не удалось создать ссылку. Попробуй позже.");
    }
  }

  async function copyInvitation(subgroup: Subgroup, link: string): Promise<void> {
    if (await copyText(link)) {
      showToast(`Ссылка скопирована для подгруппы ${subgroup}`);
    } else {
      showToast("Не удалось скопировать ссылку");
    }
  }

  async function copyRoleInvitation(role: RoleKind, link: string): Promise<void> {
    if (await copyText(link)) {
      showToast(`Ссылка скопирована для роли «${roleTitle(role)}»`);
    } else {
      showToast("Не удалось скопировать ссылку");
    }
  }

  async function revokeInvitation(subgroup: Subgroup): Promise<void> {
    const inviteId = inviteIds.get(subgroup);
    if (!inviteId) {
      showToast("Активной ссылки для этой подгруппы нет");
      return;
    }
    try {
      await api.revokeInvite(inviteId);
      setInvitations((current) =>
        current.map((invitation) =>
          invitation.subgroup === subgroup
            ? {
                ...invitation,
                link: null,
                botLink: null,
                miniAppLink: null,
                expiresAt: null,
                id: undefined,
              }
            : invitation,
        ),
      );
      setInviteIds((current) => {
        const next = new Map(current);
        next.delete(subgroup);
        return next;
      });
      showToast(`Ссылка отозвана для подгруппы ${subgroup}`);
    } catch {
      showToast("Не удалось отозвать ссылку. Попробуй позже.");
    }
  }

  async function revokeRoleInvitation(role: RoleKind): Promise<void> {
    const inviteId = roleInviteIds.get(role);
    if (!inviteId) {
      showToast("Активной ссылки для этой роли нет");
      return;
    }
    try {
      await api.revokeInvite(inviteId);
      setRoleInvitations((current) => ({
        ...current,
        [role]: {
          ...current[role],
          link: null,
          botLink: null,
          miniAppLink: null,
          expiresAt: null,
          id: undefined,
        },
      }));
      setRoleInviteIds((current) => {
        const next = new Map(current);
        next.delete(role);
        return next;
      });
      showToast(`Ссылка отозвана для роли «${roleTitle(role)}»`);
    } catch {
      showToast("Не удалось отозвать ссылку. Попробуй позже.");
    }
  }

  const handleSetRole = useCallback(
    async (
      student: Student,
      role: "elder" | "helper" | "student",
    ): Promise<void> => {
      try {
        await api.setUserRole(student.id, role);
        const newRoleLabel: Student["role"] =
          role === "elder" ? "Староста" : role === "helper" ? "Зам старосты" : "Студент";
        setStudentRoles((prev) => {
          const next = new Map<string, Student["role"]>();
          for (const item of students) {
            if (role === "elder") {
              const currentRole = prev.get(item.id) ?? item.role;
              next.set(
                item.id,
                item.id === student.id
                  ? "Староста"
                  : currentRole === "Староста" || item.id === currentUser?.id
                    ? "Студент"
                    : currentRole,
              );
            } else {
              next.set(
                item.id,
                item.id === student.id ? newRoleLabel : prev.get(item.id) ?? item.role,
              );
            }
          }
          return next;
        });
        showToast(`${student.name} теперь ${newRoleLabel.toLowerCase()}`);
      } catch {
        showToast("Не удалось изменить роль. Попробуй позже.");
      }
    },
    [students, currentUser?.id, showToast],
  );

  const handleMakeHead = useCallback(
    (student: Student): Promise<void> => handleSetRole(student, "elder"),
    [handleSetRole],
  );

  async function handleGroupCreated(groupName: string): Promise<void> {
    showToast(`Группа «${groupName}» успешно создана! Вы назначены старостой.`);
    const updated = await reload();
    if (updated) {
      setCanManage(true);
      setActiveTab("invites");
    }
  }

  const handleSelectGroup = useCallback(
    async (groupId: string): Promise<void> => {
      setSelectedGroupId(groupId);
      await loadGroupContext(groupId);
      showToast("Выбрана активная группа для управления");
    },
    [loadGroupContext, showToast],
  );

  async function handleSetElder(groupId: string, userId: string): Promise<void> {
    try {
      await api.setGroupElder(groupId, userId);
      const updated = await api.listAdminGroups();
      setAdminGroups(updated);
      showToast("Староста группы успешно назначен");
    } catch {
      showToast("Не удалось назначить старосту");
    }
  }

  const isAdmin = currentUser?.role === "admin";
  // The panel always works in one group context: an explicitly selected admin
  // group, otherwise the user's own group (admins have one after creating it).
  const activeGroupId = selectedGroupId ?? currentUser?.group_id ?? null;

  return (
    <div>
      <div className="admin-tabs" role="tablist" aria-label="Управление группой">
        {isAdmin ? (
          <button
            className={`admin-tab-btn${activeTab === "all_groups" ? " is-active" : ""}`}
            id="all-groups-tab"
            type="button"
            role="tab"
            aria-controls="all-groups-panel"
            aria-selected={activeTab === "all_groups"}
            onClick={() => setActiveTab("all_groups")}
          >
            Все группы
            {activeTab === "all_groups" ? <span className="admin-tab-indicator" aria-hidden="true" /> : null}
          </button>
        ) : null}
        <button
          className={`admin-tab-btn${activeTab === "invites" ? " is-active" : ""}`}
          id="invites-tab"
          type="button"
          role="tab"
          aria-controls="invites-panel"
          aria-selected={activeTab === "invites"}
          onClick={() => setActiveTab("invites")}
        >
          Приглашения
          {activeTab === "invites" ? <span className="admin-tab-indicator" aria-hidden="true" /> : null}
        </button>
        <button
          className={`admin-tab-btn${activeTab === "students" ? " is-active" : ""}`}
          id="students-tab"
          type="button"
          role="tab"
          aria-controls="students-panel"
          aria-selected={activeTab === "students"}
          onClick={() => setActiveTab("students")}
        >
          Студенты
          {activeTab === "students" ? <span className="admin-tab-indicator" aria-hidden="true" /> : null}
        </button>
        {showCreateGroupTab ? (
          <button
            className={`admin-tab-btn${activeTab === "create_group" ? " is-active" : ""}`}
            id="create-group-tab"
            type="button"
            role="tab"
            aria-controls="create-group-panel"
            aria-selected={activeTab === "create_group"}
            onClick={() => setActiveTab("create_group")}
          >
            Создать группу
            {activeTab === "create_group" ? <span className="admin-tab-indicator" aria-hidden="true" /> : null}
          </button>
        ) : null}
      </div>

      {helperGroups.length > 0 ? (
        <div
          style={{
            marginBottom: "1rem",
            padding: "0.5rem 0.75rem",
            backgroundColor: "var(--surface)",
            borderRadius: "var(--radius-sm)",
            border: "1px solid var(--border)",
            fontSize: "0.85rem",
          }}
        >
          <strong>Вы назначены хелпером в группах: </strong>
          {helperGroups.map((g) => (
            <span
              key={g.id}
              style={{
                marginLeft: "0.5rem",
                padding: "2px 8px",
                backgroundColor: "var(--surface-hover)",
                borderRadius: "4px",
                border: "1px solid var(--border)",
              }}
            >
              {g.name}
            </span>
          ))}
        </div>
      ) : null}

      {activeTab === "all_groups" && isAdmin ? (
        <div id="all-groups-panel" role="tabpanel" aria-labelledby="all-groups-tab">
          <AllGroupsCard
            groups={adminGroups}
            activeGroupId={activeGroupId}
            onSelectGroup={handleSelectGroup}
            onSetElder={handleSetElder}
          />
        </div>
      ) : activeTab === "create_group" && showCreateGroupTab ? (
        <div id="create-group-panel" role="tabpanel" aria-labelledby="create-group-tab">
          <CreateGroupCard onSuccess={handleGroupCreated} />
        </div>
      ) : !canManage ? (
        <p className="kanban-empty">
          Управление доступно старосте и администратору группы.
        </p>
      ) : activeTab === "students" ? (
        <div id="students-panel" role="tabpanel" aria-labelledby="students-tab">
          <StudentsList
            students={students}
            studentRoles={studentRoles}
            currentUserId={currentUser?.id}
            onMakeHead={handleMakeHead}
            onSetRole={handleSetRole}
          />
        </div>
      ) : (
        <section
          className="invite-grid"
          id="invites-panel"
          role="tabpanel"
          aria-labelledby="invites-tab"
        >
          {isAdmin && !activeGroupId ? (
            <p className="kanban-empty">
              Приглашения создаются в контексте группы. Выберите группу во вкладке
              «Все группы».
            </p>
          ) : (
            <>
              {invitations.map((invitation) => (
                <InviteCard
                  key={invitation.subgroup}
                  title={`Подгруппа ${invitation.subgroup}`}
                  description="Многоразовая ссылка для студентов подгруппы"
                  invitation={invitation}
                  linkLabel={`Ссылка для подгруппы ${invitation.subgroup}`}
                  copyLabel={`Копировать ссылку для подгруппы ${invitation.subgroup}`}
                  createLabel={`Создать ссылку для подгруппы ${invitation.subgroup}`}
                  revokeLabel={`Отозвать ссылку для подгруппы ${invitation.subgroup}`}
                  onCreate={() => createInvitation(invitation.subgroup)}
                  onCopy={(link) => copyInvitation(invitation.subgroup, link)}
                  onRevoke={() => revokeInvitation(invitation.subgroup)}
                />
              ))}
              {ROLE_CARDS.map((card) => (
                <InviteCard
                  key={card.role}
                  title={card.title}
                  description={card.description}
                  invitation={roleInvitations[card.role]}
                  linkLabel={`Ссылка для роли «${card.title.toLowerCase()}»`}
                  copyLabel={`Копировать ссылку для роли ${card.title}`}
                  createLabel={`Создать ссылку для роли ${card.title}`}
                  revokeLabel={`Отозвать ссылку для роли ${card.title}`}
                  onCreate={() => createRoleInvitation(card.role)}
                  onCopy={(link) => copyRoleInvitation(card.role, link)}
                  onRevoke={() => revokeRoleInvitation(card.role)}
                />
              ))}
            </>
          )}
        </section>
      )}
    </div>
  );
}
