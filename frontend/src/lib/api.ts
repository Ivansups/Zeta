export type ApiSchedulePair = {
  id: string;
  group_id?: string;
  group_name: string;
  day_of_week: string;
  pair_number: number;
  start_time: string;
  end_time: string;
  subject: string;
  subject_id?: string | null;
  lesson_type?: string | null;
  teacher?: string | null;
  teacher_title?: string | null;
  room?: string | null;
  building?: string | null;
  is_online: boolean;
  subgroup?: number | null;
  week_parity?: string | null;
  notes?: string[] | null;
};

export type ApiSchedulePairCreate = {
  group_id?: string;
  day_of_week: string;
  pair_number: number;
  start_time: string;
  end_time: string;
  week_parity?: string;
  subgroup?: number | null;
  subject: string;
  subject_id?: string | null;
  teacher?: string | null;
  teacher_title?: string | null;
  room?: string | null;
  building?: string | null;
  is_online?: boolean;
  lesson_type?: string;
  notes?: string[];
};

export type ApiSchedulePairUpdate = Partial<ApiSchedulePairCreate>;

export type ApiUnresolvedCell = {
  raw_text: string;
  course: number;
  group: string;
  day_of_week: string;
  pair_number: number;
  start_time: string;
  end_time: string;
  week_parity: string;
};

export type ApiScheduleParseResult = {
  lessons: Array<{
    course: number;
    direction: string;
    program?: string | null;
    group: string;
    subgroup?: number | null;
    day_of_week: string;
    pair_number: number;
    start_time: string;
    end_time: string;
    week_parity: string;
    subject: string;
    subject_id?: string | null;
    teacher?: string | null;
    teacher_title?: string | null;
    room?: string | null;
    is_online: boolean;
    lesson_type: string;
    notes: string[];
    parsed_by: string;
  }>;
  unresolved_cells: ApiUnresolvedCell[];
  total_cells_processed: number;
  regex_parsed_count: number;
  llm_parsed_count: number;
  unresolved_count: number;
};

export type ApiScheduleGroupOption = {
  course: number;
  name: string;
};

export type ApiScheduleSheetOption = {
  name: string;
  groups: ApiScheduleGroupOption[];
};

export type ApiScheduleInspection = {
  sheets: ApiScheduleSheetOption[];
};

export type ApiScheduleScope = {
  sheet_name: string;
  course: number;
  group_name: string;
};

export type ApiScheduleImportScope = ApiScheduleScope & {
  target_group_id: string;
};

export type ApiUser = {
  id: string;
  telegram_id: number;
  role: "admin" | "elder" | "helper" | "curator" | "student" | "guest";
  group_id?: string | null;
  group_name?: string | null;
  subgroup_number?: number | null;
  display_name?: string | null;
  username?: string | null;
  photo_url?: string | null;
  group_require_homework_moderation?: boolean;
};

export type ApiGroup = {
  id: string;
  name: string;
  faculty?: string | null;
  university?: string | null;
  require_homework_moderation?: boolean;
  created_at: string;
};

export type ApiGroupAdminSummary = {
  id: string;
  name: string;
  faculty?: string | null;
  university?: string | null;
  created_at: string;
  elder?: ApiUser | null;
  helpers: ApiUser[];
  students_count: number;
};

export type ApiHomeworkInput = {
  title?: string;
  description: string;
  deadline?: string | null;
  subject?: string;
  subgroup?: number | null;
  schedule_pair_id?: string | null;
  lesson_date?: string | null;
  group_id?: string | null;
  is_personal?: boolean;
  target_type?: string;
  participant_ids?: string[];
};

export type ApiHomeworkParticipant = {
  user_id: string;
  display_name?: string | null;
  is_submitted: boolean;
  submitted_at?: string | null;
};

export type ApiHomework = {
  id: string;
  group_id?: string | null;
  group_name?: string | null;
  schedule_pair_id?: string | null;
  subgroup?: number | null;
  title: string;
  description: string;
  subject?: string | null;
  deadline?: string | null;
  lesson_date?: string | null;
  is_personal?: boolean;
  status?: "approved" | "pending_approval" | "rejected" | "recalled";
  target_type?: "all" | "subgroup" | "custom";
  moderation_comment?: string | null;
  approved_by_id?: string | null;
  edited_by_id?: string | null;
  submitted_to_group_at?: string | null;
  is_completed?: boolean;
  participants?: ApiHomeworkParticipant[];
  created_by_id?: string | null;
  created_at: string;
  updated_at: string;
};

export type ApiHomeworkDraft = {
  id: string;
  user_id: string;
  group_id: string;
  title?: string | null;
  subject?: string | null;
  description?: string | null;
  deadline?: string | null;
  subgroup?: number | null;
  expires_at: string;
  raw_text: string;
};

export type ApiHomeworkPreview = {
  subject: string;
  subject_id?: string | null;
  description: string;
  deadline: string | null;
  subgroup: number | null;
};

export type ApiInvite = {
  id: string;
  role: string;
  group_id?: string | null;
  subgroup_number?: number | null;
  /** Raw token is returned only once, by the create endpoints. */
  token?: string | null;
  /** Empty for invites listed after creation: the raw link is not recoverable. */
  invite_url: string;
  is_single_use?: boolean;
  is_revoked?: boolean;
  activations_count?: number;
  created_at: string;
  expires_at: string;
};

export type ApiInvitePreview = {
  group_id?: string | null;
  elder_name?: string | null;
  group_name?: string | null;
  subgroup_number?: number | null;
  role: string;
  expires_at: string;
};

const SESSION_MARKER_KEY = "zeta-session";

/** Mark the client session as active so 401 responses trigger token refresh. */
export function markSessionActive(): void {
  if (typeof document !== "undefined") {
    document.cookie = `${SESSION_MARKER_KEY}=1; path=/; SameSite=Lax`;
  }
}

/** The auth cookies are httpOnly; the proxy mirrors them into this marker. */
function hasSessionMarker(): boolean {
  return document.cookie
    .split(";")
    .some((cookie) => cookie.trim() === `${SESSION_MARKER_KEY}=1`);
}

let refreshInFlight: Promise<boolean> | null = null;

/**
 * Single refresh per page load: the promise is never reset, so a failed
 * attempt is not retried by the next widget that also got a 401.
 */
function refreshSession(): Promise<boolean> {
  refreshInFlight ??= hasSessionMarker()
    ? fetch("/api/auth/refresh", { method: "POST" })
        .then((response) => {
          if (response.ok) {
            refreshInFlight = null;
          }
          return response.ok;
        })
        .catch(() => false)
    : Promise.resolve(false);
  return refreshInFlight;
}

export function redirectToLogin(): void {
  if (
    typeof window !== "undefined" &&
    !window.location.pathname.startsWith("/login")
  ) {
    const returnTo = window.location.pathname + window.location.search;
    const target =
      returnTo && returnTo !== "/"
        ? `/login?next=${encodeURIComponent(returnTo)}`
        : "/login";
    // Full reload after the session is gone: it drops stale client caches.
    window.location.href = target;
  }
}

/**
 * Fetch with one transparent token refresh per page load.
 *
 * Several widgets call the API at the same moment, so on a cold start they all
 * get 401. They share the single `refreshSession` attempt: a failed refresh is
 * not retried until the next full reload. If the retry still fails after a
 * successful refresh, the session is genuinely gone and we stop retrying.
 */
async function request(
  url: string,
  init?: RequestInit,
  options?: { skipAuthRedirect?: boolean },
): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 401) {
    return response;
  }

  if (!(await refreshSession())) {
    if (!options?.skipAuthRedirect) {
      redirectToLogin();
    }
    return response;
  }

  const retried = await fetch(url, init);
  if (retried.status === 401 && !options?.skipAuthRedirect) {
    redirectToLogin();
  }
  return retried;
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(
      (errorData as { detail?: string }).detail || `Request failed with status ${res.status}`
    );
  }
  return res.json() as Promise<T>;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
}

function scheduleScopeParams(scope: ApiScheduleScope): URLSearchParams {
  return new URLSearchParams({
    sheet_name: scope.sheet_name,
    course: String(scope.course),
    group_name: scope.group_name,
  });
}

function scheduleScopeQuery(scope?: ApiScheduleScope): string {
  if (!scope) {
    return "";
  }
  return `?${scheduleScopeParams(scope).toString()}`;
}

function scheduleImportQuery(scope: ApiScheduleImportScope): string {
  const query = scheduleScopeParams(scope);
  query.set("target_group_id", scope.target_group_id);
  return `?${query.toString()}`;
}

async function fetchMe(): Promise<ApiUser | null> {
  try {
    const res = await request(
      "/api/auth/me",
      { method: "GET" },
      { skipAuthRedirect: true },
    );
    if (res.status === 401) {
      return null;
    }
    return await handleResponse<ApiUser>(res);
  } catch {
    return null;
  }
}

let meInFlight: Promise<ApiUser | null> | null = null;

export const api = {
  async getMe(): Promise<ApiUser | null> {
    meInFlight ??= fetchMe().finally(() => {
      meInFlight = null;
    });
    return meInFlight;
  },

  async createGroup(data: { name: string; faculty?: string; university?: string }): Promise<ApiGroup> {
    const res = await request("/api/auth/groups", jsonInit("POST", data));
    return handleResponse<ApiGroup>(res);
  },

  async leaveGroup(): Promise<ApiUser> {
    const res = await request("/api/auth/groups/leave", jsonInit("POST"));
    return handleResponse<ApiUser>(res);
  },

  async logout(): Promise<void> {
    await request("/api/auth/logout", { method: "POST" });
  },

  async getDaySchedule(params: {
    day: string;
    group_name?: string;
    group_id?: string;
    subgroup?: number;
  }): Promise<ApiSchedulePair[]> {
    const query = new URLSearchParams();
    query.set("day", params.day);
    if (params.group_name) query.set("group_name", params.group_name);
    if (params.group_id) query.set("group_id", params.group_id);
    if (params.subgroup) query.set("subgroup", String(params.subgroup));

    const res = await request(`/api/schedule/day?${query.toString()}`, { method: "GET" });
    return handleResponse<ApiSchedulePair[]>(res);
  },

  async getWeekSchedule(
    params: {
      group_name?: string;
      group_id?: string;
      subgroup?: number;
      parity?: string;
    } = {},
    options?: { signal?: AbortSignal },
  ): Promise<ApiSchedulePair[]> {
    const query = new URLSearchParams();
    if (params.group_name) query.set("group_name", params.group_name);
    if (params.group_id) query.set("group_id", params.group_id);
    if (params.subgroup) query.set("subgroup", String(params.subgroup));
    if (params.parity) query.set("parity", params.parity);

    const res = await request(`/api/schedule/week?${query.toString()}`, {
      method: "GET",
      signal: options?.signal,
    });
    return handleResponse<ApiSchedulePair[]>(res);
  },

  async createSchedulePair(data: ApiSchedulePairCreate): Promise<ApiSchedulePair> {
    const res = await request("/api/schedule/pairs", jsonInit("POST", data));
    return handleResponse<ApiSchedulePair>(res);
  },

  async updateSchedulePair(
    pairId: string,
    data: ApiSchedulePairUpdate,
  ): Promise<ApiSchedulePair> {
    const res = await request(`/api/schedule/pairs/${pairId}`, jsonInit("PATCH", data));
    return handleResponse<ApiSchedulePair>(res);
  },

  async deleteSchedulePair(
    pairId: string,
    options?: { keepalive?: boolean },
  ): Promise<void> {
    const res = await request(`/api/schedule/pairs/${pairId}`, {
      method: "DELETE",
      keepalive: options?.keepalive,
    });
    if (!res.ok) {
      throw new Error(`Failed to delete schedule pair: ${res.status}`);
    }
  },

  async inspectScheduleWorkbook(file: File): Promise<ApiScheduleInspection> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await request("/api/schedule/inspect-workbook", {
      method: "POST",
      body: formData,
    });
    return handleResponse<ApiScheduleInspection>(res);
  },

  async parseScheduleWorkbook(
    file: File,
    scope?: ApiScheduleScope,
  ): Promise<ApiScheduleParseResult> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await request(
      `/api/schedule/parse${scheduleScopeQuery(scope)}`,
      { method: "POST", body: formData },
    );
    return handleResponse<ApiScheduleParseResult>(res);
  },

  async importScheduleWorkbook(
    file: File,
    scope: ApiScheduleImportScope,
  ): Promise<{ groups_processed: number; pairs_saved: number }> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await request(
      `/api/schedule/import${scheduleImportQuery(scope)}`,
      { method: "POST", body: formData },
    );
    return handleResponse<{ groups_processed: number; pairs_saved: number }>(res);
  },

  async getHomeworks(
    params?: {
      group_id?: string;
      subgroup?: number;
      date_from?: string;
      date_to?: string;
    },
    options?: { signal?: AbortSignal },
  ): Promise<ApiHomework[]> {
    const query = new URLSearchParams();
    if (params?.group_id) query.set("group_id", params.group_id);
    if (params?.subgroup) query.set("subgroup", String(params.subgroup));
    if (params?.date_from) query.set("date_from", params.date_from);
    if (params?.date_to) query.set("date_to", params.date_to);

    const qs = query.toString();
    const res = await request(`/api/homework${qs ? `?${qs}` : ""}`, {
      method: "GET",
      signal: options?.signal,
    });
    return handleResponse<ApiHomework[]>(res);
  },

  async createHomework(data: ApiHomeworkInput): Promise<ApiHomework> {
    const res = await request("/api/homework", jsonInit("POST", data));
    return handleResponse<ApiHomework>(res);
  },

  async updateHomework(
    homeworkId: string,
    data: Partial<ApiHomeworkInput>,
  ): Promise<ApiHomework> {
    const res = await request(
      `/api/homework/${homeworkId}`,
      jsonInit("PATCH", data),
    );
    return handleResponse<ApiHomework>(res);
  },

  async deleteHomework(
    homeworkId: string,
    options?: { keepalive?: boolean },
  ): Promise<void> {
    const res = await request(`/api/homework/${homeworkId}`, {
      method: "DELETE",
      keepalive: options?.keepalive,
    });
    if (!res.ok) {
      throw new Error(`Failed to delete homework: ${res.status}`);
    }
  },

  async suggestHomework(homeworkId: string): Promise<ApiHomework> {
    const res = await request(`/api/homework/${homeworkId}/suggest`, jsonInit("POST"));
    return handleResponse<ApiHomework>(res);
  },

  async recallHomework(homeworkId: string): Promise<ApiHomework> {
    const res = await request(`/api/homework/${homeworkId}/recall`, jsonInit("POST"));
    return handleResponse<ApiHomework>(res);
  },

  async moderateHomework(
    homeworkId: string,
    data: {
      action: "approve" | "reject";
      moderation_comment?: string;
      title?: string;
      description?: string;
      deadline?: string | null;
      subgroup?: number | null;
      subject?: string;
      target_type?: string;
      participant_ids?: string[];
    },
  ): Promise<ApiHomework> {
    const res = await request(`/api/homework/${homeworkId}/moderate`, jsonInit("POST", data));
    return handleResponse<ApiHomework>(res);
  },

  async updateParticipantStatus(
    homeworkId: string,
    userId: string,
    isSubmitted: boolean,
  ): Promise<ApiHomeworkParticipant> {
    const res = await request(
      `/api/homework/${homeworkId}/participants/${userId}/status`,
      jsonInit("POST", { is_submitted: isSubmitted }),
    );
    return handleResponse<ApiHomeworkParticipant>(res);
  },

  async toggleHomeworkCompletion(
    homeworkId: string,
  ): Promise<{ homework_id: string; is_completed: boolean; completed_at?: string | null }> {
    const res = await request(`/api/homework/${homeworkId}/complete`, jsonInit("POST"));
    return handleResponse<{
      homework_id: string;
      is_completed: boolean;
      completed_at?: string | null;
    }>(res);
  },

  async parseHomework(text: string): Promise<ApiHomeworkPreview> {
    const res = await request("/api/homework/parse", jsonInit("POST", { text }));
    return handleResponse<ApiHomeworkPreview>(res);
  },

  async createStudentInvite(
    subgroupNumber: number,
    groupId?: string,
  ): Promise<ApiInvite> {
    const res = await request(
      "/api/auth/invites/student",
      jsonInit("POST", {
        subgroup_number: subgroupNumber,
        ...(groupId ? { group_id: groupId } : {}),
      }),
    );
    return handleResponse<ApiInvite>(res);
  },

  async listInvites(options?: { signal?: AbortSignal }): Promise<ApiInvite[]> {
    const res = await request("/api/auth/invites", {
      method: "GET",
      signal: options?.signal,
    });
    return handleResponse<ApiInvite[]>(res);
  },

  async createRoleInvite(
    role: "helper" | "curator",
    groupId?: string,
  ): Promise<ApiInvite> {
    const res = await request(
      "/api/auth/invites/role",
      jsonInit("POST", {
        role,
        ...(groupId ? { group_id: groupId } : {}),
      }),
    );
    return handleResponse<ApiInvite>(res);
  },

  async revokeInvite(inviteId: string): Promise<void> {
    const res = await request(`/api/auth/invites/${inviteId}`, { method: "DELETE" });
    if (!res.ok) {
      throw new Error(`Failed to revoke invite: ${res.status}`);
    }
  },

  async joinGroup(inviteToken: string): Promise<ApiUser> {
    const res = await request(
      "/api/auth/invites/join",
      jsonInit("POST", { token: inviteToken }),
    );
    return handleResponse<ApiUser>(res);
  },

  async previewInvite(
    inviteToken: string,
    options?: { signal?: AbortSignal },
  ): Promise<ApiInvitePreview> {
    const res = await request(
      "/api/auth/invites/preview",
      { ...jsonInit("POST", { token: inviteToken }), signal: options?.signal },
    );
    return handleResponse<ApiInvitePreview>(res);
  },

  async listUsers(options?: { signal?: AbortSignal }): Promise<ApiUser[]> {
    const res = await request("/api/auth/users", {
      method: "GET",
      signal: options?.signal,
    });
    return handleResponse<ApiUser[]>(res);
  },

  async setUserRole(
    userId: string,
    role: "elder" | "student" | "helper",
  ): Promise<ApiUser> {
    const res = await request(
      `/api/auth/users/${userId}/role`,
      jsonInit("PATCH", { role }),
    );
    return handleResponse<ApiUser>(res);
  },

  async listAdminGroups(options?: {
    signal?: AbortSignal;
  }): Promise<ApiGroupAdminSummary[]> {
    const res = await request("/api/auth/admin/groups", {
      method: "GET",
      signal: options?.signal,
    });
    return handleResponse<ApiGroupAdminSummary[]>(res);
  },

  async setGroupElder(groupId: string, userId: string): Promise<ApiUser> {
    const res = await request(
      `/api/auth/admin/groups/${groupId}/elder`,
      jsonInit("PATCH", { user_id: userId }),
    );
    return handleResponse<ApiUser>(res);
  },

  async listGroupHelpers(groupId: string): Promise<ApiUser[]> {
    const res = await request(`/api/auth/groups/${groupId}/helpers`, { method: "GET" });
    return handleResponse<ApiUser[]>(res);
  },

  async addGroupHelper(groupId: string, userId: string): Promise<void> {
    const res = await request(
      `/api/auth/groups/${groupId}/helpers`,
      jsonInit("POST", { user_id: userId }),
    );
    if (!res.ok) {
      throw new Error(`Failed to add helper: ${res.status}`);
    }
  },

  async removeGroupHelper(groupId: string, userId: string): Promise<void> {
    const res = await request(
      `/api/auth/groups/${groupId}/helpers/${userId}`,
      { method: "DELETE" },
    );
    if (!res.ok) {
      throw new Error(`Failed to remove helper: ${res.status}`);
    }
  },

  async listMyHelperGroups(options?: { signal?: AbortSignal }): Promise<ApiGroup[]> {
    const res = await request("/api/auth/users/me/helper-groups", {
      method: "GET",
      signal: options?.signal,
    });
    return handleResponse<ApiGroup[]>(res);
  },

  async updateGroupSettings(
    groupId: string,
    settings: { require_homework_moderation: boolean },
  ): Promise<ApiGroup> {
    const res = await request(
      `/api/auth/groups/${groupId}/settings`,
      jsonInit("PATCH", settings),
    );
    return handleResponse<ApiGroup>(res);
  },

  async getGroup(groupId: string): Promise<ApiGroup> {
    const res = await request(`/api/auth/groups/${groupId}`, { method: "GET" });
    return handleResponse<ApiGroup>(res);
  },
};
