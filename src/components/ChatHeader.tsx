import { BookUser, History, Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, SlidersHorizontal, SquarePen } from 'lucide-react';
import { resolveTarget } from '../lib/llm';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { Avatar, IconButton } from './ui';

export function shortModel(model: string): string {
  if (!model) return '';
  const tail = model.split('/').pop() ?? model;
  return tail.length > 34 ? `${tail.slice(0, 32)}…` : tail;
}

export function ChatHeader() {
  const activeChatId = useLibrary((s) => s.activeChatId);
  const char = useLibrary((s) => s.cards.find((c) => c.id === s.activeCharId));
  const chatCount = useLibrary((s) => s.chats.filter((c) => c.characterId === s.activeCharId).length);
  const newChat = useLibrary((s) => s.newChat);
  const model = useSettings((s) => resolveTarget(s).model);
  const presetName = useSettings((s) => s.presets.find((p) => p.id === s.presetId)?.name ?? '');
  const hasKey = useSettings((s) => {
    const t = resolveTarget(s);
    return t.provider === 'custom' ? !!t.baseUrl && !!t.model : !!t.apiKey && !!t.model;
  });
  const sidebarHidden = useSettings((s) => s.theme.sidebarHidden === true);
  const messagingView = useSettings((s) => s.theme.reading === 'messaging');
  const updateTheme = useSettings((s) => s.updateTheme);
  const setSidebar = useUi((s) => s.setSidebar);
  const openSheet = useUi((s) => s.openSheet);
  const closeSheet = useUi((s) => s.closeSheet);

  if (!char || !activeChatId) return null;

  const modelLabel = hasKey && model ? shortModel(model) : 'Set up model';

  return (
    <header className="glass-strong safe-top relative z-20 flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-2 py-2 sm:px-4">
      {/* Wrappers carry the breakpoint display — IconButton's own inline-flex would beat a `hidden` class
          passed to it (same specificity, later in the stylesheet), which put both icons on phones. */}
      <span className="inline-flex md:hidden">
        <IconButton label="Characters" onClick={() => setSidebar(true)}>
          <Menu size={19} />
        </IconButton>
      </span>
      <span className="hidden md:inline-flex">
        <IconButton
          label={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
          onClick={() => updateTheme({ sidebarHidden: !sidebarHidden })}
        >
          {sidebarHidden ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
        </IconButton>
      </span>

      <button
        type="button"
        onClick={() => openSheet('character', undefined, char.id)}
        className="tap-highlight flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-1.5 py-1 text-left hover:bg-white/[0.05]"
        title="Open character sheet"
      >
        <Avatar name={char.name} src={char.avatar} enlarge={false} className="h-10 w-10 rounded-xl sm:h-11 sm:w-11" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-tight font-semibold text-white">{char.name}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              closeSheet();
              openSheet('settings', 'connection');
            }}
            className={`mt-0.5 flex max-w-full items-center gap-1.5 truncate text-[11px] ${hasKey && model ? 'text-zinc-400 hover:text-zinc-200' : 'text-amber-300/90 hover:text-amber-200'}`}
            title="Change model in settings"
          >
            <span
              className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${hasKey ? 'bg-emerald-400' : 'bg-amber-400'}`}
            />
            <span className="truncate">
              {modelLabel}
              {presetName ? ` · ${presetName}` : ''}
            </span>
          </button>
        </span>
      </button>

      <div className="flex items-center gap-0.5">
        <div className="hidden sm:block">
          <IconButton label="New chat" title="New chat" onClick={() => newChat(char.id, 0)}>
            <SquarePen size={17} />
          </IconButton>
        </div>
        <IconButton
          label="Chats"
          title="Chat history"
          onClick={() => openSheet('chats')}
          className="relative"
        >
          <History size={18} />
          {chatCount > 1 && (
            <span className="bg-accent absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold text-white">
              {chatCount}
            </span>
          )}
        </IconButton>
        <div className="hidden sm:block">
          <IconButton
            label="Character sheet"
            title="Character sheet"
            onClick={() => openSheet('character', undefined, char.id)}
          >
            <BookUser size={18} />
          </IconButton>
        </div>
        <IconButton
          label={messagingView ? 'Roleplay view' : 'Messaging view'}
          title={messagingView ? 'Switch to roleplay view' : 'Switch to messaging view'}
          onClick={() => updateTheme({ reading: messagingView ? 'roleplay' : 'messaging' })}
        >
          <MessageSquare size={18} />
        </IconButton>
        <IconButton label="Settings" title="Settings" onClick={() => openSheet('settings', 'connection')}>
          <SlidersHorizontal size={18} />
        </IconButton>
      </div>
    </header>
  );
}
