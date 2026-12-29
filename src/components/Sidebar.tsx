import { useMemo, useRef, useState } from 'react';
import { ChevronRight, Feather, Flame, Search, Settings, Star, Upload, UserPlus, X } from 'lucide-react';
import { importFiles } from '../lib/files';
import { useLibrary } from '../store/library';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { useSpark } from '../store/spark';
import { Avatar, IconButton } from './ui';

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const cards = useLibrary((s) => s.cards);
  const activeCharId = useLibrary((s) => s.activeCharId);
  const openCharacter = useLibrary((s) => s.openCharacter);
  const addCharacters = useLibrary((s) => s.addCharacters);
  const toggleFav = useLibrary((s) => s.toggleFav);
  const userName = useSettings((s) => s.userName);
  const userAvatar = useSettings((s) => s.userAvatar);
  const openSheet = useUi((s) => s.openSheet);
  const closeSheet = useUi((s) => s.closeSheet);
  const toast = useUi((s) => s.toast);
  const setSidebar = useUi((s) => s.setSidebar);

  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = cards.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)) ||
        c.creator.toLowerCase().includes(q),
    );
    return [...filtered].sort((a, b) => Number(b.fav) - Number(a.fav) || b.createdAt - a.createdAt);
  }, [cards, query]);

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const { added, errors } = await importFiles(files);
    if (added.length > 0) {
      const saved = await addCharacters(added);
      const names = saved.slice(0, 3).map((c) => c.name).join(', ');
      toast(`Imported ${saved.length} character${saved.length > 1 ? 's' : ''}: ${names}${saved.length > 3 ? '…' : ''}`, 'ok');
      openCharacter(saved[0].id);
      onNavigate?.();
    }
    if (errors.length > 0) {
      toast(`${errors[0]}${errors.length > 1 ? ` (+${errors.length - 1} more)` : ''}`, 'error');
    }
    if (added.length === 0 && errors.length === 0) toast('Nothing to import from those files.', 'info');
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <input
        ref={fileRef}
        type="file"
        accept=".png,.json,image/png,application/json"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void handleFiles(files);
        }}
      />

      {/* brand */}
      <div className="safe-top flex items-center gap-3 px-4 pt-4 pb-3">
        <div className="gradient-accent glow-accent grid h-10 w-10 place-items-center rounded-2xl">
          <Feather size={19} className="text-white" strokeWidth={2.2} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-[19px] leading-none font-semibold tracking-tight text-white">Everquill</div>
          <div className="mt-1 text-[9px] font-medium tracking-[0.26em] text-zinc-500 uppercase">Roleplay Studio</div>
        </div>
        <IconButton label="Close menu" className="md:hidden" onClick={() => setSidebar(false)}>
          <X size={18} />
        </IconButton>
      </div>

      {/* search + import */}
      <div className="flex items-center gap-2 px-3 pb-3">
        <div className="relative flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search characters…"
            className="h-10 w-full rounded-xl border border-white/[0.07] bg-white/[0.04] pr-3 pl-9 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none transition focus:border-white/20 focus:bg-white/[0.06]"
          />
        </div>
        <IconButton label="Import character cards" title="Import cards (.png / .json)" onClick={() => fileRef.current?.click()}>
          <Upload size={17} />
        </IconButton>
      </div>

      {/* Spark — dating-app game mode */}
      <div className="px-3 pb-3">
        <button
          type="button"
          data-testid="open-spark"
          onClick={() => {
            closeSheet();
            onNavigate?.();
            useSpark.getState().setOpen(true);
          }}
          className="tap-highlight flex w-full items-center gap-3 rounded-2xl border border-rose-400/20 bg-gradient-to-r from-rose-500/[0.16] via-orange-400/[0.07] to-transparent px-3 py-2.5 text-left hover:border-rose-400/35"
        >
          <span
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white shadow-lg"
            style={{ background: 'linear-gradient(135deg,#ff4d6d 0%,#ff7a45 55%,#ffb347 100%)' }}
          >
            <Flame size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-white">
              Spark
              <span className="rounded-full bg-rose-400/15 px-1.5 py-px text-[8.5px] font-semibold tracking-wider text-rose-200 uppercase">
                dating mode
              </span>
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-zinc-400">Swipe cards, match & text like a dating app</span>
          </span>
          <ChevronRight size={15} className="shrink-0 text-zinc-500" />
        </button>
      </div>

      {/* character list */}
      <div
        className={`scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-2 ${dragging ? 'rounded-2xl bg-accent-soft' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(Array.from(e.dataTransfer.files ?? []));
        }}
      >
        {cards.length === 0 ? (
          <div className="mx-1 mt-2 rounded-2xl border border-dashed border-white/12 px-4 py-7 text-center">
            <Upload size={22} className="mx-auto text-zinc-500" />
            <p className="mt-3 text-sm text-zinc-300">No characters yet</p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Drop a SillyTavern card here or browse for a <span className="text-zinc-300">.png</span> /{' '}
              <span className="text-zinc-300">.json</span> file.
            </p>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="gradient-accent mt-4 inline-flex h-9 items-center gap-2 rounded-xl px-4 text-xs font-medium text-white"
            >
              <Upload size={14} /> Import cards
            </button>
          </div>
        ) : list.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-zinc-500">No character matches “{query}”.</p>
        ) : (
          <ul className="space-y-0.5">
            {list.map((c) => {
              const active = c.id === activeCharId;
              return (
                <li key={c.id} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      openCharacter(c.id);
                      onNavigate?.();
                    }}
                    className={`tap-highlight group flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left ${
                      active
                        ? 'border-accent-soft bg-accent-soft'
                        : 'border-transparent hover:border-white/[0.06] hover:bg-white/[0.045]'
                    }`}
                  >
                    <Avatar name={c.name} src={c.avatar} enlarge={false} className="h-11 w-11 rounded-xl" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-zinc-100">{c.name}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-zinc-500">
                        {c.tags.length > 0 ? c.tags.slice(0, 3).join(' · ') : c.lorebook.entries.length > 0 ? 'Lorebook' : 'Character'}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={c.fav ? 'Remove from favourites' : 'Add to favourites'}
                    title={c.fav ? 'Favourite' : 'Add to favourites'}
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleFav(c.id);
                    }}
                    className={`absolute top-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-lg transition ${
                      c.fav ? 'text-amber-300' : 'text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-zinc-200 focus:opacity-100'
                    }`}
                  >
                    <Star size={13} fill={c.fav ? 'currentColor' : 'none'} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* footer */}
      <div className="safe-bottom border-t border-white/[0.06] px-3 pt-3 pb-3">
        <button
          type="button"
          onClick={() => {
            closeSheet();
            onNavigate?.();
            openSheet('settings', 'persona');
          }}
          className="tap-highlight mb-2 flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-white/[0.05]"
        >
          <Avatar
            name={userName.trim() || 'Traveler'}
            src={userAvatar || undefined}
            enlarge={false}
            title="Your profile — tap to change"
            className="h-8 w-8 rounded-full"
            textClass="text-xs"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] tracking-wider text-zinc-500 uppercase">Playing as</span>
            <span className="block truncate text-sm text-zinc-200">{userName.trim() || 'Traveler'}</span>
          </span>
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              closeSheet();
              onNavigate?.();
              openSheet('character', undefined, 'new');
            }}
            className="tap-highlight flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] text-xs font-medium text-zinc-200 hover:bg-white/[0.09]"
          >
            <UserPlus size={15} /> New card
          </button>
          <button
            type="button"
            onClick={() => {
              closeSheet();
              onNavigate?.();
              openSheet('settings', 'connection');
            }}
            className="tap-highlight flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] text-xs font-medium text-zinc-200 hover:bg-white/[0.09]"
          >
            <Settings size={15} /> Settings
          </button>
        </div>
      </div>
    </div>
  );
}
