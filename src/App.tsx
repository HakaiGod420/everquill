import { useEffect } from 'react';
import { Loader2, PanelLeftOpen, X } from 'lucide-react';
import { importFiles } from './lib/files';
import { initSync } from './lib/sync';
import { cx } from './lib/util';
import { useLibrary } from './store/library';
import { useSettings } from './store/settings';
import { useUi } from './store/ui';
import { CharacterSheet } from './components/CharacterSheet';
import { ChatHeader } from './components/ChatHeader';
import { ChatsSheet } from './components/ChatsSheet';
import { ChatView } from './components/ChatView';
import { Composer } from './components/Composer';
import { Lightbox } from './components/Lightbox';
import { SettingsSheet } from './components/SettingsSheet';
import { SparkApp } from './components/spark/SparkApp';
import { Sidebar } from './components/Sidebar';
import { Welcome } from './components/Welcome';

export default function App() {
  const load = useLibrary((s) => s.load);
  const ready = useLibrary((s) => s.ready);
  const activeChatId = useLibrary((s) => s.activeChatId);
  const activeCharId = useLibrary((s) => s.activeCharId);
  const addCharacters = useLibrary((s) => s.addCharacters);
  const openCharacter = useLibrary((s) => s.openCharacter);

  const sidebarOpen = useUi((s) => s.sidebarOpen);
  const setSidebar = useUi((s) => s.setSidebar);
  const dragActive = useUi((s) => s.dragActive);
  const setDragActive = useUi((s) => s.setDragActive);
  const toasts = useUi((s) => s.toasts);
  const dismissToast = useUi((s) => s.dismissToast);
  const toast = useUi((s) => s.toast);

  const accent = useSettings((s) => s.theme.accent);
  const fontScale = useSettings((s) => s.theme.fontScale);
  const glow = useSettings((s) => s.theme.glow);
  const sidebarHidden = useSettings((s) => s.theme.sidebarHidden === true);
  const updateTheme = useSettings((s) => s.updateTheme);

  useEffect(() => {
    // Load the browser cache first, then connect to the project's server data (if served by server.mjs).
    void (async () => {
      await load();
      await initSync();
    })();
  }, [load]);

  // Theme variables
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--font-scale', String(fontScale));
    root.style.setProperty('--glow', String(glow));
  }, [accent, fontScale, glow]);

  // Global drag & drop for character cards
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragActive(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragActive(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragActive(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      void (async () => {
        const { added, errors } = await importFiles(files);
        if (added.length > 0) {
          const saved = await addCharacters(added);
          toast(`Imported ${saved.length} character${saved.length > 1 ? 's' : ''}: ${saved[0].name}`, 'ok');
          openCharacter(saved[0].id);
        }
        if (errors.length > 0) toast(errors[0] + (errors.length > 1 ? ` (+${errors.length - 1} more)` : ''), 'error');
      })();
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [addCharacters, openCharacter, setDragActive, toast]);

  const showChat = !!activeCharId && !!activeChatId;

  return (
    <div className="relative flex h-dvh w-full overflow-hidden">
      <div className="aurora" aria-hidden />

      {/* desktop / tablet sidebar — can be hidden with the header button (theme.sidebarHidden) */}
      <aside
        className={cx(
          'relative z-10 w-[300px] shrink-0 border-r border-white/[0.06] bg-[#0a0a15]/70 backdrop-blur-2xl lg:w-[320px]',
          sidebarHidden ? 'hidden' : 'hidden md:flex',
        )}
      >
        <Sidebar />
      </aside>

      {/* sidebar hidden on tablet/desktop and nothing to show in the header yet: a button to bring it back */}
      {sidebarHidden && !showChat && (
        <button
          type="button"
          aria-label="Show sidebar"
          title="Show sidebar"
          onClick={() => updateTheme({ sidebarHidden: false })}
          className="glass tap-highlight fixed top-3 left-3 z-30 hidden h-10 w-10 place-items-center rounded-xl text-zinc-300 hover:text-white md:grid"
        >
          <PanelLeftOpen size={18} />
        </button>
      )}

      {/* mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="anim-fade absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setSidebar(false)} />
          <aside className="anim-drawer glass-strong absolute inset-y-0 left-0 flex w-[86%] max-w-[340px] flex-col border-r border-white/10 shadow-2xl">
            <Sidebar onNavigate={() => setSidebar(false)} />
          </aside>
        </div>
      )}

      <main className="relative z-10 flex min-w-0 flex-1 flex-col">
        {!ready ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 size={16} className="animate-spin" /> Opening your library…
          </div>
        ) : showChat ? (
          <>
            <ChatHeader />
            <ChatView />
            <Composer />
          </>
        ) : (
          <Welcome />
        )}
      </main>

      <CharacterSheet />
      <SettingsSheet />
      <ChatsSheet />
      <SparkApp />
      <Lightbox />

      {/* drop overlay */}
      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-[#07070d]/80 p-6 backdrop-blur-md">
          <div className="anim-pop aurora-border w-full max-w-md rounded-3xl border-2 border-dashed bg-white/[0.04] px-8 py-12 text-center">
            <div className="gradient-accent glow-accent mx-auto grid h-14 w-14 place-items-center rounded-2xl text-2xl text-white">
              ↓
            </div>
            <p className="font-display mt-4 text-xl font-semibold text-white">Drop character cards to import</p>
            <p className="mt-1 text-xs text-zinc-400">SillyTavern PNG or JSON · V1, V2 and V3 cards</p>
          </div>
        </div>
      )}

      {/* toasts */}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4 sm:bottom-6">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'anim-rise pointer-events-auto flex max-w-md items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed shadow-2xl backdrop-blur-xl',
              t.kind === 'error'
                ? 'border-rose-500/30 bg-[#2a0f16]/95 text-rose-100'
                : t.kind === 'ok'
                  ? 'border-emerald-500/25 bg-[#0d1f17]/95 text-emerald-100'
                  : 'border-white/10 bg-[#12121f]/95 text-zinc-200',
            )}
          >
            <span className="min-w-0 flex-1 break-words">{t.text}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => dismissToast(t.id)}
              className="mt-0.5 shrink-0 text-zinc-500 hover:text-white"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
