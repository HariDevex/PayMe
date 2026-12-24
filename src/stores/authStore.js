import { create } from 'zustand';
import { apiRequest, getRuntimeConfig, getStoredToken, setStoredToken } from '../lib/api.js';

export const useAuthStore = create((set, get) => ({
  status: 'loading', // loading | setup | unauthenticated | must-change-password | authenticated
  user: null,
  runtime: null,
  error: null,

  async init() {
    set({ status: 'loading', error: null });
    try {
      const runtime = await getRuntimeConfig();
      set({ runtime });
      const setup = await apiRequest('/api/setup/status', { auth: false });
      if (!setup.initialized) {
        set({ status: 'setup', user: null });
        return;
      }
      const token = getStoredToken();
      if (!token) {
        set({ status: 'unauthenticated', user: null });
        return;
      }
      try {
        const user = await apiRequest('/api/auth/me');
        set({ status: user.mustChangePassword ? 'must-change-password' : 'authenticated', user });
      } catch {
        setStoredToken(null);
        set({ status: 'unauthenticated', user: null });
      }
    } catch (error) {
      set({
        status: 'error',
        error: error.message || 'Unable to start PayMe services',
      });
    }
  },

  async login(username, password) {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { username, password },
      auth: false,
    });
    setStoredToken(data.token);
    set({
      user: data.user,
      status: data.user.mustChangePassword ? 'must-change-password' : 'authenticated',
      error: null,
    });
    return data.user;
  },

  async logout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Local session may already be expired; clearing the client token is still correct.
    }
    setStoredToken(null);
    set({ user: null, status: 'unauthenticated' });
  },

  async changePassword(currentPassword, newPassword) {
    await apiRequest('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
    setStoredToken(null);
    set({ user: null, status: 'unauthenticated' });
  },

  async refreshUser() {
    const user = await apiRequest('/api/auth/me');
    set({ user, status: user.mustChangePassword ? 'must-change-password' : 'authenticated' });
    return user;
  },

  handleUnauthorized() {
    setStoredToken(null);
    if (get().status !== 'setup') {
      set({ user: null, status: 'unauthenticated' });
    }
  },
}));
