import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

const TOKEN_KEY = 'tikdogs.token';

interface AuthState {
  token: string | null;
  ready: boolean;
  load: () => Promise<void>;
  setToken: (t: string | null) => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  token: null,
  ready: false,
  load: async () => {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    set({ token, ready: true });
  },
  setToken: async (token) => {
    if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
    set({ token });
  },
}));
