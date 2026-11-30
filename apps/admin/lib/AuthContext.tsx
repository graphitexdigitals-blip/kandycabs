'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import { UserProfile, SendOtpResponse, VerifyOtpResponse, KandyApiClient, apiClient } from '@kandy-cabs/shared';

export interface AuthContextType {
  user: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sendOtp: (phone: string, role?: string) => Promise<SendOtpResponse>;
  verifyOtp: (phone: string, otp: string, fullName?: string) => Promise<VerifyOtpResponse>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<UserProfile | null>;
  client: KandyApiClient;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export interface AuthProviderProps {
  children: React.ReactNode;
  client?: KandyApiClient;
  initialUser?: UserProfile | null;
}

export function AuthProvider({
  children,
  client = apiClient,
  initialUser = null,
}: AuthProviderProps) {
  // Pure initial state matching SSR to prevent any hydration mismatch
  const [user, setUser] = useState<UserProfile | null>(initialUser);
  const [isLoading, setIsLoading] = useState<boolean>(!initialUser);

  const isMounted = useRef(false);

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    try {
      // 12s safety timeout for cross-region Supabase network latency
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 12000)
      );
      const fetchPromise = client.auth.getMe();
      const currentUser = await Promise.race([fetchPromise, timeoutPromise]);
      if (currentUser) {
        setUser(currentUser);
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.setItem('kandy_user', JSON.stringify(currentUser));
        }
        return currentUser;
      } else {
        // If server explicitly returned null / 401 unauthenticated
        const token = await client.getToken();
        if (!token) {
          setUser(null);
          if (typeof window !== 'undefined' && window.localStorage) {
            localStorage.removeItem('kandy_user');
          }
        }
        return null;
      }
    } catch (err) {
      console.error('Failed to refresh user session:', err);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [client]);

  useEffect(() => {
    // Client-side hydration from localStorage only once on mount
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const stored = localStorage.getItem('kandy_user');
        const token = localStorage.getItem('kandy_token');
        if (stored) {
          const parsed = JSON.parse(stored);
          setUser(parsed);
          setIsLoading(false);
        }
        if (token && typeof document !== 'undefined') {
          document.cookie = `kandy_session=${token}; path=/; max-age=2592000; SameSite=Lax`;
        }
      } catch (e) {
        console.error('Failed to parse cached user:', e);
      }
    }

    if (!isMounted.current) {
      isMounted.current = true;
      refreshUser();
    }
  }, [refreshUser]);

  const sendOtp = useCallback(
    async (phone: string, role?: string): Promise<SendOtpResponse> => {
      return await client.auth.sendOtp(phone, role);
    },
    [client]
  );

  const verifyOtp = useCallback(
    async (
      phone: string,
      otp: string,
      fullName?: string
    ): Promise<VerifyOtpResponse> => {
      setIsLoading(true);
      try {
        const response = await client.auth.verifyOtp(phone, otp, fullName);
        if (response.user) {
          setUser(response.user);
          if (typeof window !== 'undefined' && window.localStorage) {
            localStorage.setItem('kandy_user', JSON.stringify(response.user));
          }
          if (response.token && typeof document !== 'undefined') {
            document.cookie = `kandy_session=${response.token}; path=/; max-age=2592000; SameSite=Lax`;
          }
        }
        return response;
      } finally {
        setIsLoading(false);
      }
    },
    [client]
  );

  const logout = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    try {
      await client.auth.logout();
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      setUser(null);
      setIsLoading(false);
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.removeItem('kandy_user');
        localStorage.removeItem('kandy_token');
      }
      if (typeof document !== 'undefined') {
        document.cookie = 'kandy_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
      }
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
    }
  }, [client]);

  const value: AuthContextType = {
    user,
    isLoading,
    isAuthenticated: !!user,
    sendOtp,
    verifyOtp,
    logout,
    refreshUser,
    client,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

const defaultAuthContext: AuthContextType = {
  user: null,
  isLoading: false,
  isAuthenticated: false,
  sendOtp: async () => ({ success: false, message: 'Auth not initialized' }),
  verifyOtp: async () => ({ success: false, message: 'Auth not initialized' }),
  logout: async () => {},
  refreshUser: async () => null,
  client: apiClient,
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    return defaultAuthContext;
  }
  return context;
}
