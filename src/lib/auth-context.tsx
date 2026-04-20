'use client';

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';

export interface AuthUser {
  id: string;
  username: string;
  display_name: string;
  role: 'company_admin' | 'tech_dept' | 'division_user' | 'project_user';
  role_display: string;
  division_id: string | null;
  project_id: string | null;
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<{ success: boolean; message: string }>;
  logout: () => void;
  isAuthenticated: boolean;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

const TOKEN_KEY = 'qms_auth_token';
const USER_KEY = 'qms_auth_user';

function getBaseUrl(): string {
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Restore session from localStorage on mount
  useEffect(() => {
    try {
      const storedToken = localStorage.getItem(TOKEN_KEY);
      const storedUser = localStorage.getItem(USER_KEY);

      if (storedToken && storedUser) {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));

        // Validate token with server
        fetch(`${getBaseUrl()}/api/auth`, {
          headers: { Authorization: `Bearer ${storedToken}` },
        }).then(res => {
          if (!res.ok) {
            // Token expired or invalid, clear auth state
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(USER_KEY);
            setToken(null);
            setUser(null);
          }
        }).catch(() => {
          // Network error, keep local state
        });
      }
    } catch {
      // Invalid stored data, clear everything
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    }
    setLoading(false);
  }, []);

  // Listen for auth-expired events from API layer (e.g. 401 responses)
  useEffect(() => {
    const handleAuthExpired = () => {
      setToken(null);
      setUser(null);
    };
    window.addEventListener('qms:auth-expired', handleAuthExpired);
    return () => window.removeEventListener('qms:auth-expired', handleAuthExpired);
  }, []);

  const login = useCallback(async (username: string, password: string): Promise<{ success: boolean; message: string }> => {
    try {
      const res = await fetch(`${getBaseUrl()}/api/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        return { success: false, message: data.error || '登录失败' };
      }

      const { token: newToken, user: authUser } = data;

      // Store
      localStorage.setItem(TOKEN_KEY, newToken);
      localStorage.setItem(USER_KEY, JSON.stringify(authUser));
      setToken(newToken);
      setUser(authUser);

      return { success: true, message: '登录成功' };
    } catch (err) {
      return { success: false, message: '网络错误，请重试' };
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const isAuthenticated = !!user && !!token;

  const hasPermission = useCallback((permission: string): boolean => {
    if (!user) return false;
    switch (permission) {
      case 'manage_notices':
        return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'division_user';
      case 'manage_settings':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      case 'manage_users':
        return user.role === 'tech_dept';
      case 'view_all':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      case 'create_notice':
        return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'division_user';
      case 'push_notification':
        return true; // All authenticated users can push notifications
      case 'configure_push':
        return user.role === 'tech_dept' || user.role === 'company_admin';
      case 'import_export':
        return user.role === 'tech_dept';
      case 'admin_operations':
        return user.role === 'tech_dept';
      case 'manage_organization':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      case 'submit_rectification':
        return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'project_user';
      case 'verify_rectification':
        return user.role === 'company_admin' || user.role === 'tech_dept' || user.role === 'division_user';
      // QMS-specific permissions
      case 'manage_quality_plans':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      case 'manage_inspections':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      case 'manage_materials':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      case 'manage_documents':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      case 'view_quality_reports':
        return user.role === 'company_admin' || user.role === 'tech_dept';
      default:
        return false;
    }
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, isAuthenticated, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useAuthToken(): string | null {
  const { token } = useAuth();
  return token;
}
