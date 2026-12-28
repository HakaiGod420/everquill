import { create } from 'zustand';

export type SheetType = 'settings' | 'character' | 'chats' | 'import' | null;
export type SettingsTab =
  | 'connection'
  | 'generation'
  | 'prompt'
  | 'worlds'
  | 'extensions'
  | 'persona'
  | 'appearance'
  | 'data';
export type ToastKind = 'info' | 'ok' | 'error';

export interface StorageInfo {
  /** 'server' = project data/ folder via /api (shared by every device); 'local' = this browser only. */
  mode: 'local' | 'server';
  state: 'idle' | 'busy' | 'error';
  lastSyncAt: number | null;
  message?: string;
}

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

interface UiStore {
  sidebarOpen: boolean;
  sheet: SheetType;
  settingsTab: SettingsTab;
  toasts: Toast[];
  draft: string;
  dragActive: boolean;
  editingCharacterId: string | null;
  /** Enlarged picture viewer (avatars). `src` is undefined for letter-only avatars. */
  lightbox: { name: string; src?: string } | null;
  setSidebar: (open: boolean) => void;
  openSheet: (sheet: SheetType, tab?: SettingsTab, charId?: string) => void;
  closeSheet: () => void;
  toast: (text: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
  setDraft: (text: string) => void;
  appendDraft: (text: string) => void;
  setDragActive: (active: boolean) => void;
  openLightbox: (picture: { name: string; src?: string }) => void;
  closeLightbox: () => void;
  /** Bumped whenever the composer sends a message so the chat jumps to the newest text. */
  scrollTick: number;
  requestScrollToBottom: () => void;
  /** Where data lives right now (server data/ folder or this browser). */
  storage: StorageInfo;
  setStorage: (patch: Partial<StorageInfo>) => void;
}

let toastSeq = 0;

export const useUi = create<UiStore>()((set, get) => ({
  sidebarOpen: false,
  sheet: null,
  settingsTab: 'connection',
  toasts: [],
  draft: '',
  dragActive: false,
  editingCharacterId: null,
  lightbox: null,

  setSidebar: (open) => set({ sidebarOpen: open }),

  openSheet: (sheet, tab, charId) =>
    set({
      sheet,
      ...(tab ? { settingsTab: tab } : {}),
      editingCharacterId: sheet === 'character' ? (charId ?? get().editingCharacterId) : get().editingCharacterId,
    }),

  closeSheet: () => set({ sheet: null, editingCharacterId: null }),

  toast: (text, kind = 'info') => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, kind === 'error' ? 6500 : 3600);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setDraft: (text) => set({ draft: text }),

  appendDraft: (text) => set((s) => ({ draft: s.draft + text })),

  setDragActive: (active) => set({ dragActive: active }),

  openLightbox: (picture) => set({ lightbox: picture }),

  closeLightbox: () => set({ lightbox: null }),

  scrollTick: 0,

  requestScrollToBottom: () => set((s) => ({ scrollTick: s.scrollTick + 1 })),

  storage: { mode: 'local', state: 'idle', lastSyncAt: null },
  setStorage: (patch) => set((st) => ({ storage: { ...st.storage, ...patch } })),
}));
