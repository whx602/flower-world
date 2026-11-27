import { create } from 'zustand';
import type { UserPublic } from '@garden/shared';
import { apiAuth, getToken, setToken } from './api';

export type View =
  | { name: 'garden' }
  | { name: 'shop' }
  | { name: 'shelf' }
  | { name: 'bag' }
  | { name: 'album' }
  | { name: 'friends' }
  | { name: 'friend'; userId: string }
  | { name: 'admin' };

interface ToastItem {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

interface AppState {
  token: string | null;
  user: UserPublic | null;
  unlockedPages: number[];
  unlockedSeedIds: string[];
  view: View;
  initialized: boolean;
  toasts: ToastItem[];
  toastSeq: number;

  init: () => Promise<void>;
  login: (id: string, password: string) => Promise<void>;
  register: (nickname: string, password: string) => Promise<void>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  setView: (v: View) => void;
  toast: (text: string, kind?: ToastItem['kind']) => void;
  dismissToast: (id: number) => void;
}

export const useStore = create<AppState>((set, get) => ({
  token: getToken(),
  user: null,
  unlockedPages: [],
  unlockedSeedIds: [],
  view: { name: 'garden' },
  initialized: false,
  toasts: [],
  toastSeq: 0,

  init: async () => {
    const token = getToken();
    if (!token) {
      set({ initialized: true });
      return;
    }
    try {
      const { data } = await apiAuth.me();
      set({
        user: data.user,
        unlockedPages: data.unlocked_pages,
        unlockedSeedIds: data.unlocked_seed_ids,
        initialized: true,
      });
    } catch {
      setToken(null);
      set({ token: null, user: null, initialized: true });
    }
  },

  login: async (id, password) => {
    const { data } = await apiAuth.login(id, password);
    setToken(data.token);
    set({ token: data.token, user: data.user, view: { name: 'garden' } });
    await get().refreshMe();
  },

  register: async (nickname, password) => {
    const { data } = await apiAuth.register(nickname, password);
    setToken(data.token);
    set({ token: data.token, user: data.user, view: { name: 'garden' } });
    await get().refreshMe();
  },

  logout: () => {
    setToken(null);
    set({ token: null, user: null, view: { name: 'garden' } });
  },

  refreshMe: async () => {
    const { data } = await apiAuth.me();
    set({
      user: data.user,
      unlockedPages: data.unlocked_pages,
      unlockedSeedIds: data.unlocked_seed_ids,
    });
  },

  setView: (v) => set({ view: v }),

  toast: (text, kind = 'info') => {
    const id = get().toastSeq + 1;
    set((s) => ({ toastSeq: id, toasts: [...s.toasts, { id, text, kind }] }));
    setTimeout(() => get().dismissToast(id), 3000);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
