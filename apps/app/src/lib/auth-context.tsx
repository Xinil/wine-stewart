import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AuthResponse,
  MeResponse,
  MembershipSummary,
  PublicUser,
  RegisterInput,
} from "@wine-stewart/shared";
import { ApiClientError, apiRequest, errorMessage } from "./api-client";
import { normalizeBaseUrl, resolveApiBaseUrl } from "./api-base";
import { getStoredValue, removeStoredValue, setStoredValue, storageKeys } from "./storage";
import { queryClient } from "./query-client";

export type AuthStatus = "loading" | "anonymous" | "authenticated";

interface AuthState {
  status: AuthStatus;
  token: string | null;
  user: PublicUser | null;
  memberships: MembershipSummary[];
  activeInventoryId: string | null;
  override: string | null;
  bootstrapError: string | null;
}

export interface AuthContextValue extends AuthState {
  apiBaseUrl: string;
  apiBaseUrlOverride: string | null;
  activeMembership: MembershipSummary | null;
  isInstanceAdmin: boolean;
  login(email: string, password: string): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>;
  updateApiBaseUrl(value: string | null): Promise<void>;
  selectInventory(inventoryId: string): Promise<void>;
  refreshSession(): Promise<void>;
}

const initialState: AuthState = {
  status: "loading",
  token: null,
  user: null,
  memberships: [],
  activeInventoryId: null,
  override: null,
  bootstrapError: null,
};

const AuthContext = createContext<AuthContextValue | null>(null);

function pickActiveInventoryId(
  preferred: string | null | undefined,
  memberships: MembershipSummary[]
): string | null {
  if (preferred && memberships.some((membership) => membership.inventoryId === preferred)) {
    return preferred;
  }
  return memberships[0]?.inventoryId ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(initialState);
  const stateRef = useRef<AuthState>(initialState);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const applySession = useCallback(
    async (token: string, override: string | null, preferredInventoryId?: string | null) => {
      const me = await apiRequest<MeResponse>(resolveApiBaseUrl(override), "/auth/me", { token });
      const activeInventoryId = pickActiveInventoryId(
        preferredInventoryId ?? stateRef.current.activeInventoryId,
        me.memberships
      );

      if (activeInventoryId) {
        await setStoredValue(storageKeys.activeInventoryId, activeInventoryId);
      } else {
        await removeStoredValue(storageKeys.activeInventoryId);
      }

      setState({
        status: "authenticated",
        token,
        user: me.user,
        memberships: me.memberships,
        activeInventoryId,
        override,
        bootstrapError: null,
      });
    },
    []
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const [storedToken, storedOverride, storedActiveId] = await Promise.all([
        getStoredValue(storageKeys.token),
        getStoredValue(storageKeys.apiBaseUrl),
        getStoredValue(storageKeys.activeInventoryId),
      ]);
      const override = storedOverride ? normalizeBaseUrl(storedOverride) : null;
      if (cancelled) return;

      if (!storedToken) {
        setState({
          status: "anonymous",
          token: null,
          user: null,
          memberships: [],
          activeInventoryId: storedActiveId,
          override,
          bootstrapError: null,
        });
        return;
      }

      try {
        await applySession(storedToken, override, storedActiveId);
      } catch (error) {
        if (cancelled) return;
        // Keep the token in storage: a wrong server URL should not sign the user out.
        setState({
          status: "anonymous",
          token: null,
          user: null,
          memberships: [],
          activeInventoryId: null,
          override,
          bootstrapError:
            error instanceof ApiClientError && error.isUnauthorized
              ? "Your session expired. Sign in again."
              : errorMessage(error),
        });
        if (error instanceof ApiClientError && error.isUnauthorized) {
          await removeStoredValue(storageKeys.token);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applySession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const auth = await apiRequest<AuthResponse>(
        resolveApiBaseUrl(stateRef.current.override),
        "/auth/login",
        { method: "POST", body: { email, password } }
      );
      await setStoredValue(storageKeys.token, auth.token);
      queryClient.clear();
      await applySession(auth.token, stateRef.current.override);
    },
    [applySession]
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const auth = await apiRequest<AuthResponse>(
        resolveApiBaseUrl(stateRef.current.override),
        "/auth/register",
        { method: "POST", body: input }
      );
      await setStoredValue(storageKeys.token, auth.token);
      queryClient.clear();
      await applySession(auth.token, stateRef.current.override);
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    await Promise.all([
      removeStoredValue(storageKeys.token),
      removeStoredValue(storageKeys.activeInventoryId),
    ]);
    queryClient.clear();
    setState((current) => ({
      status: "anonymous",
      token: null,
      user: null,
      memberships: [],
      activeInventoryId: null,
      override: current.override,
      bootstrapError: null,
    }));
  }, []);

  const updateApiBaseUrl = useCallback(
    async (value: string | null) => {
      const normalized = value && value.trim() ? normalizeBaseUrl(value) : null;

      if (normalized) {
        await setStoredValue(storageKeys.apiBaseUrl, normalized);
      } else {
        await removeStoredValue(storageKeys.apiBaseUrl);
      }
      queryClient.clear();

      const token = stateRef.current.token;
      if (!token) {
        setState((current) => ({ ...current, override: normalized, bootstrapError: null }));
        return;
      }

      try {
        await applySession(token, normalized);
      } catch (error) {
        if (error instanceof ApiClientError && error.isUnauthorized) {
          await removeStoredValue(storageKeys.token);
          setState({
            status: "anonymous",
            token: null,
            user: null,
            memberships: [],
            activeInventoryId: null,
            override: normalized,
            bootstrapError: "That server did not accept this session. Sign in again.",
          });
          throw error;
        }
        setState((current) => ({
          ...current,
          override: normalized,
          bootstrapError: errorMessage(error),
        }));
        throw error;
      }
    },
    [applySession]
  );

  const selectInventory = useCallback(async (inventoryId: string) => {
    await setStoredValue(storageKeys.activeInventoryId, inventoryId);
    setState((current) => ({ ...current, activeInventoryId: inventoryId }));
  }, []);

  const refreshSession = useCallback(async () => {
    const { token, override } = stateRef.current;
    if (!token) return;
    await applySession(token, override);
  }, [applySession]);

  const value = useMemo<AuthContextValue>(() => {
    const activeMembership =
      state.memberships.find((membership) => membership.inventoryId === state.activeInventoryId) ??
      null;

    return {
      ...state,
      apiBaseUrl: resolveApiBaseUrl(state.override),
      apiBaseUrlOverride: state.override,
      activeMembership,
      isInstanceAdmin: state.user?.isInstanceAdmin ?? false,
      login,
      register,
      logout,
      updateApiBaseUrl,
      selectInventory,
      refreshSession,
    };
  }, [state, login, register, logout, updateApiBaseUrl, selectInventory, refreshSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
