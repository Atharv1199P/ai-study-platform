import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { supabase } from '../services/supabase';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [userData, setUserData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [wasAuthenticated, setWasAuthenticated] = useState(false);

  const loadProfile = async (user) => {
    if (!user) {
      setUserData(null);
      return;
    }

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      // eslint-disable-next-line no-console
      console.error('Error loading profile:', error);
      setUserData({
        id: user.id,
        email: user.email,
        name: user.user_metadata?.full_name || '',
        role: user.user_metadata?.role || 'student',
      });
      return;
    }

    // Profile should always exist due to the insert in register function
    if (!data) {
      setUserData({
        id: user.id,
        email: user.email,
        name: user.user_metadata?.full_name || '',
        role: user.user_metadata?.role || 'student',
      });
      return;
    }

    setUserData({
      id: data.id,
      email: data.email,
      name: data.full_name,
      role: data.role || 'student',
    });
  };

  const register = useCallback(async (email, password, name, role = 'student') => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: name,
          role: role
        }
      }
    });

    if (error) {
      throw error;
    }

    // Insert user profile data into the users table
    if (data.user) {
      const { error: profileError } = await supabase
        .from('users')
        .insert({
          id: data.user.id,
          email: data.user.email,
          full_name: name,
          role: role
        });

      if (profileError) {
        console.error('Error creating user profile:', profileError);
        // Don't throw error here as auth user was created successfully
      }
    }

    return data;
  }, []);
  const login = useCallback(async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) throw error;

    // Profile will be loaded by onAuthStateChange listener
    return data;
  }, []);
  const logout = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Error during signOut:', e);
    }
    setCurrentUser(null);
    setUserData(null);
  }, []);

  useEffect(() => {
    const init = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      setCurrentUser(session?.user ?? null);
      if (session?.user) {
        await loadProfile(session.user);
      }
      setLoading(false);
    };

    init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      // Update current user from session
      setCurrentUser(session?.user ?? null);

      if (session?.user) {
        setWasAuthenticated(true);
        await loadProfile(session.user);
      } else {
        setUserData(null);

        // Disable automatic redirects to prevent redirect loops
        // Users will be redirected by React Router instead
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(() => ({
    currentUser,
    userData,
    register,
    login,
    logout,
    loading,
  }), [currentUser, userData, register, login, logout, loading, wasAuthenticated]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

