import { useRef, useState } from 'react';
import { ArrowRight, Feather, Layers, Loader2, ScrollText, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { chatPreview } from '../lib/chat';
import { importFiles, loadStarterCharacters } from '../lib/files';
import { errorMessage, formatRelative } from '../lib/util';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';
import { Avatar, Button } from './ui';

const FEATURES = [
  {
    icon: Layers,
    title: 'Cards that just work',
    text: 'SillyTavern V1, V2 and V3 cards as PNG or JSON — lorebooks, alternate greetings, depth prompts, example dialogue, the lot.',
  },
  {
    icon: ScrollText,
    title: 'Your table, your rules',
    text: 'Switch between roleplay presets, toggle prompt modules, add an author’s note or turn on dice-check game mastering.',
  },
  {
    icon: ShieldCheck,
    title: 'Private by design',
    text: 'Characters, chats and keys live in this browser only. Back them up to a file whenever you like — it runs offline too.',
  },
];

export function Welcome() {
  const cards = useLibrary((s) => s.cards);
  const chats = useLibrary((s) => s.chats);
  const ready = useLibrary((s) => s.ready);
  const addCharacters = useLibrary((s) => s.addCharacters);
  const openCharacter = useLibrary((s) => s.openCharacter);
  const toast = useUi((s) => s.toast);
  const fileRef = useRef<HTMLInputElement>(null);
  const [starterBusy, setStarterBusy] = useState(false);

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const { added, errors } = await importFiles(files);
    if (added.length > 0) {
      const saved = await addCharacters(added);
      toast(`Imported ${saved.length} character${saved.length > 1 ? 's' : ''}`, 'ok');
      openCharacter(saved[0].id);
    }
    if (errors.length > 0) toast(`${errors[0]}${errors.length > 1 ? ` (+${errors.length - 1} more)` : ''}`, 'error');
    if (added.length === 0 && errors.length === 0) toast('Nothing to import from those files.', 'info');
  };

  const handleStarter = async () => {
    if (starterBusy) return;
    setStarterBusy(true);
    try {
      const res = await loadStarterCharacters(cards.map((c) => c.name));
      if (res.added.length > 0) {
        const saved = await addCharacters(res.added);
        toast(`Added ${saved.length} starter character${saved.length > 1 ? 's' : ''}`, 'ok');
        openCharacter(saved[0].id);
      } else if (res.skipped > 0) {
        toast('The starter characters are already in your library.', 'info');
      } else {
        toast('The starter pack could not be loaded.', 'error');
      }
      if (res.failed.length > 0) toast(`Starter pack issue: ${res.failed[0]}`, 'error');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setStarterBusy(false);
    }
  };

  const latestByChar = new Map<string, (typeof chats)[number]>();
  for (const c of chats) {
    const cur = latestByChar.get(c.characterId);
    if (!cur || c.updatedAt > cur.updatedAt) latestByChar.set(c.characterId, c);
  }

  return (
    <div className="scroll-thin relative min-h-0 flex-1 overflow-y-auto">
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
      <div className="mx-auto w-full max-w-5xl px-4 pt-8 pb-14 sm:px-8 sm:pt-14">
        {/* hero */}
        <div className="relative">
          <div className="anim-float pointer-events-none absolute -top-6 right-2 hidden h-28 w-28 items-center justify-center rounded-[2rem] glass sm:flex">
            <Feather size={44} className="text-accent" strokeWidth={1.4} />
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] font-medium tracking-[0.18em] text-zinc-400 uppercase">
            <span className="bg-accent inline-block h-1.5 w-1.5 rounded-full" />
            Local-first · OpenRouter-ready · SillyTavern cards
          </span>
          <h1 className="font-display mt-5 max-w-2xl text-[2.1rem] leading-[1.08] font-semibold tracking-tight text-white sm:text-5xl">
            Write worlds worth <span className="gradient-text">getting lost in.</span>
          </h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-400">
            Everquill is a private roleplay studio. Import the SillyTavern character cards you love, connect a
            model through OpenRouter, and shape the rules of the table. Your library stays on your own machine —
            the project’s data/ folder when the bundled server is running, or this browser otherwise — and only
            your chat requests go to the model you connect.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md" onClick={() => fileRef.current?.click()} className="h-11 px-5">
              <Upload size={16} /> Import character cards
            </Button>
            <Button variant="soft" size="md" onClick={() => void handleStarter()} disabled={starterBusy} className="h-11 px-5">
              {starterBusy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} className="text-accent" />}
              Load starter pack
            </Button>
            <span className="basis-full text-[11px] text-zinc-500 sm:basis-auto">.png or .json · drop them anywhere</span>
          </div>
        </div>

        {/* library gallery */}
        {cards.length > 0 ? (
          <section className="mt-11">
            <div className="mb-3 flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold tracking-tight text-white">Pick up a story</h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {cards.length} character{cards.length > 1 ? 's' : ''} in your library
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {cards.map((c) => {
                const last = latestByChar.get(c.id);
                const msgCount = last?.messages.length ?? 0;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openCharacter(c.id)}
                    className="tap-highlight group relative overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.03] text-left shadow-lg shadow-black/30 transition hover:border-white/20"
                  >
                    <div className="relative aspect-[4/5] overflow-hidden">
                      <Avatar name={c.name} src={c.avatar} enlarge={false} className="h-full w-full rounded-none" textClass="text-6xl" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 p-3">
                        <div className="truncate font-display text-[15px] font-semibold text-white">{c.name}</div>
                        <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                          {last ? `${msgCount} message${msgCount === 1 ? '' : 's'} · ${formatRelative(last.updatedAt)}` : 'Start a new story'}
                        </div>
                      </div>
                      <span className="absolute top-2.5 right-2.5 flex h-8 w-8 translate-y-1 items-center justify-center rounded-full bg-white/10 opacity-0 backdrop-blur transition group-hover:translate-y-0 group-hover:opacity-100">
                        <ArrowRight size={15} className="text-white" />
                      </span>
                    </div>
                    {msgCount > 0 && last && (
                      <div className="border-t border-white/[0.06] px-3 py-2 text-[11px] leading-snug text-zinc-500">
                        <span className="line-clamp-2">{chatPreview(last)}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ) : ready ? (
          <section className="mt-12 grid gap-3 sm:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="glass rounded-3xl p-5">
                <div className="bg-accent-soft grid h-10 w-10 place-items-center rounded-2xl">
                  <f.icon size={18} className="text-accent" />
                </div>
                <h3 className="mt-4 font-display text-base font-semibold text-white">{f.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">{f.text}</p>
              </div>
            ))}
          </section>
        ) : null}

        <p className="mt-10 text-center text-[11px] text-zinc-600">
          Tip: drag a character card anywhere on the page to import it. Your data stays in this browser.
        </p>
      </div>
    </div>
  );
}
