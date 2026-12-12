"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api, type ApiUser } from "@/lib/api";

/** `undefined` until the first `/auth/me` answer, then the user or null. */
export type UserState = ApiUser | null | undefined;

type UserContextValue = {
  user: UserState;
  setUser: (user: UserState) => void;
  reload: () => Promise<ApiUser | null>;
};

const UserContext = createContext<UserContextValue | null>(null);

/** Single owner of the session profile: shared across pages when mounted in RootLayout. */
export function UserProvider({
  children,
  autoFetch = true,
}: {
  children: ReactNode;
  autoFetch?: boolean;
}): React.JSX.Element {
  const existing = useContext(UserContext);
  const [user, setUser] = useState<UserState>(undefined);

  const reload = useCallback(async (): Promise<ApiUser | null> => {
    const remote = await api.getMe();
    setUser(remote);
    return remote;
  }, []);

  useEffect(() => {
    if (existing) {
      return;
    }
    let cancelled = false;

    function refresh(): void {
      void api.getMe().then((remote) => {
        if (!cancelled) {
          setUser(remote);
        }
      });
    }

    if (autoFetch) {
      refresh();
    }
    window.addEventListener("user-updated", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("user-updated", refresh);
    };
  }, [existing, autoFetch]);

  const value = useMemo(
    () => ({ user, setUser, reload }),
    [user, reload],
  );

  if (existing) {
    return <>{children}</>;
  }

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useHasUserProvider(): boolean {
  return useContext(UserContext) !== null;
}

export function useUser(): UserContextValue {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error("useUser must be used inside UserProvider");
  }
  return context;
}
