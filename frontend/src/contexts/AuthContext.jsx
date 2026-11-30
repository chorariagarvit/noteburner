import { createContext, useCallback, useContext, useMemo, useState, useEffect } from 'react';
import { API_BASE } from '../utils/apiBase';
import { localStore, sessionStore } from '../utils/storage';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Check for existing session on mount
  useEffect(() => {
    const checkAuth = async () => {
      const sessionToken = getSessionToken();
      
      if (sessionToken) {
        try {
          const response = await fetch(`${API_BASE}/api/auth/me`, {
            headers: {
              'X-Session-Token': sessionToken
            }
          });

          if (response.ok) {
            const data = await response.json();
            setUser(data.user);
          } else {
            // Invalid session, clear it
            clearSession();
          }
        } catch (error) {
          console.error('Auth check failed:', error);
          clearSession();
        }
      }
      
      setLoading(false);
    };

    void checkAuth();
  }, []);

  const login = useCallback(async (email, password, rememberMe = false) => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, rememberMe })
      });

      const data = await response.json();

      if (response.ok) {
        saveSession(data.sessionToken, data.expiresAt, rememberMe);
        setUser(data.user);
        return { success: true, user: data.user };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      console.error('Login failed:', error);
      return { success: false, error: 'Login failed' };
    }
  }, []);

  const signup = useCallback(async ({ email, password, displayName }) => {
    try {
      const response = await fetch(`${API_BASE}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, displayName })
      });

      const data = await response.json();

      if (response.ok) {
        return { success: true, user: data.user };
      } else {
        return { success: false, error: data.error, details: data.details };
      }
    } catch (error) {
      console.error('Signup failed:', error);
      return { success: false, error: 'Signup failed' };
    }
  }, []);

  const logout = useCallback(async () => {
    const sessionToken = getSessionToken();
    
    if (sessionToken) {
      try {
        await fetch(`${API_BASE}/api/auth/logout`, {
          method: 'POST',
          headers: {
            'X-Session-Token': sessionToken
          }
        });
      } catch (error) {
        console.error('Logout failed:', error);
      }
    }

    clearSession();
    setUser(null);
  }, []);

  const refreshSession = useCallback(async () => {
    const sessionToken = getSessionToken();
    
    if (!sessionToken) {
      return false;}

    try {
      const response = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        headers: {
          'X-Session-Token': sessionToken
        }
      });

      if (response.ok) {
        const data = await response.json();
        // Read the explicitly-persisted preference rather than inferring from storage state
        const rememberMe = localStore.get('rememberMe') === 'true';
        saveSession(data.sessionToken, data.expiresAt, rememberMe);
        return true;
      } else {
        clearSession();
        setUser(null);
        return false;
      }
    } catch (error) {
      console.error('Session refresh failed:', error);
      return false;
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, signup, logout, refreshSession, isAuthenticated: !!user }),
    [user, loading, login, signup, logout, refreshSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

// Helper functions for session management
function saveSession(sessionToken, expiresAt, rememberMe) {
  // Persist the rememberMe preference explicitly so refreshSession can honour it
  localStore.set('rememberMe', rememberMe ? 'true' : 'false');
  // Blocked or full storage must not break sign-in: the session then simply lasts until the page closes
  const store = rememberMe ? localStore : sessionStore;
  store.set('sessionToken', sessionToken);
  store.set('expiresAt', expiresAt);
}

function getSessionToken() {
  return localStore.get('sessionToken') || sessionStore.get('sessionToken');
}

function clearSession() {
  localStore.remove('sessionToken');
  localStore.remove('expiresAt');
  localStore.remove('rememberMe');
  sessionStore.remove('sessionToken');
  sessionStore.remove('expiresAt');
}
