import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  deleteSecureValue,
  getSecureValue,
  saveSecureValue,
  tokenStorageKeys,
} from '../api/client';
import { UserRoleCode } from './role-config';

export interface SelectedInstitution {
  id: string;
  code: string;
  name: string;
  institutionType: 'SCHOOL' | 'COLLEGE' | 'UNIVERSITY' | 'GROUP_TRUST';
  city: string;
  state: string;
}

export interface UserSession {
  userId: string;
  fullName: string;
  role: UserRoleCode;
  roleName: string;
  institutionId: string | null;
  institutionName: string;
  institutionType: string | null;
  campusName: string | null;
  featureFlags: Record<string, unknown>;
  permissions: string[];
}

interface AuthContextValue {
  isHydrating: boolean;
  session: UserSession | null;
  selectedInstitution: SelectedInstitution | null;
  setSelectedInstitution: (inst: SelectedInstitution | null) => void;
  establishSession: (payload: {
    accessToken: string;
    refreshToken: string;
    session: UserSession;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  isHydrating: true,
  session: null,
  selectedInstitution: null,
  setSelectedInstitution: () => {},
  establishSession: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isHydrating, setIsHydrating] = useState(true);
  const [session, setSession] = useState<UserSession | null>(null);
  const [selectedInstitution, setSelectedInstitution] = useState<SelectedInstitution | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const token = await getSecureValue(tokenStorageKeys.ACCESS_KEY);
        if (token) {
          const me = await apiFetch<{
            user: { id: string; fullName: string };
            activeMembership: {
              institutionId: string | null;
              role: { code: UserRoleCode; name: string };
              institution?: {
                name: string;
                institutionType: string;
                featureFlags: Record<string, unknown>;
              } | null;
              campus?: { name: string } | null;
            };
          }>('/auth/me');
          if (mounted && me?.activeMembership) {
            setSession({
              userId: me.user.id,
              fullName: me.user.fullName,
              role: me.activeMembership.role.code,
              roleName: me.activeMembership.role.name,
              institutionId: me.activeMembership.institutionId,
              institutionName: me.activeMembership.institution?.name || 'Platform Admin',
              institutionType: me.activeMembership.institution?.institutionType || null,
              campusName: me.activeMembership.campus?.name || null,
              featureFlags: me.activeMembership.institution?.featureFlags || {},
              permissions: [],
            });
          }
        }
      } catch {
        await deleteSecureValue(tokenStorageKeys.ACCESS_KEY);
        await deleteSecureValue(tokenStorageKeys.REFRESH_KEY);
      } finally {
        if (mounted) setIsHydrating(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const establishSession = async (payload: {
    accessToken: string;
    refreshToken: string;
    session: UserSession;
  }) => {
    await saveSecureValue(tokenStorageKeys.ACCESS_KEY, payload.accessToken);
    await saveSecureValue(tokenStorageKeys.REFRESH_KEY, payload.refreshToken);
    setSession(payload.session);
  };

  const logout = async () => {
    const refreshToken = await getSecureValue(tokenStorageKeys.REFRESH_KEY);
    if (refreshToken) {
      await apiFetch('/auth/logout', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ refreshToken }),
      }).catch(() => {});
    }
    await deleteSecureValue(tokenStorageKeys.ACCESS_KEY);
    await deleteSecureValue(tokenStorageKeys.REFRESH_KEY);
    setSession(null);
  };

  return (
    <AuthContext.Provider
      value={{
        isHydrating,
        session,
        selectedInstitution,
        setSelectedInstitution,
        establishSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
