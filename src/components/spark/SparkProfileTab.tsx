import { useMemo, useState } from 'react';
import { Flame, Heart, Loader2, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { DEFAULT_SPARK, generateSparkProfile, sparkChats } from '../../lib/spark';
import { errorMessage } from '../../lib/util';
import { useLibrary } from '../../store/library';
import { useSettings } from '../../store/settings';
import { useSpark } from '../../store/spark';
import { useUi } from '../../store/ui';
import { NumInput, Toggle, inputCls, textareaCls } from '../ui';
import { RoutePicker } from '../RoutePicker';
import { SKIN_GRADIENT } from './SparkVisuals';

/* ------------------------------------------------------------------ */
/* Profile tab — your own dating profile + Spark settings              */
/* ------------------------------------------------------------------ */

export function SparkProfileTab() {
  const userName = useSettings((s) => s.userName);
  const userAvatar = useSettings((s) => s.userAvatar);
  const spark = useSettings((s) => s.spark ?? DEFAULT_SPARK);
  const update = useSettings((s) => s.update);
  const chats = useLibrary((s) => s.chats);
  const resetDeck = useSpark((s) => s.resetDeck);
  const closeAll = useSpark((s) => s.closeAll);
  const setTab = useSpark((s) => s.setTab);
  const toast = useUi((s) => s.toast);

  const [ageText, setAgeText] = useState(spark.age != null ? String(spark.age) : '');
  const [city, setCity] = useState(spark.city);
  const [bio, setBio] = useState(spark.bio);
  const [interests, setInterests] = useState(spark.interests);
  const [aiIdea, setAiIdea] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState('');

  const stats = useMemo(() => {
    const vals = Object.values(spark.swiped ?? {});
    return {
      matches: sparkChats(chats).length,
      liked: vals.filter((v) => v === 'l').length,
      passed: vals.filter((v) => v === 'p').length,
    };
  }, [chats, spark.swiped]);

  const saveProfile = () => {
    const n = Number(ageText.replace(/[^\d]/g, ''));
    const age = Number.isFinite(n) && n >= 18 && n <= 5000 ? n : null;
    update({
      spark: {
        ...spark,
        age,
        city: city.trim().slice(0, 80),
        bio: bio.trim().slice(0, 600),
        interests: interests.trim().slice(0, 300),
      },
    });
    toast('Spark profile saved', 'ok');
  };

  const patchCfg = (patch: Partial<typeof spark>) => update({ spark: { ...spark, ...patch } });

  const runPersonaAi = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setAiErr('');
    try {
      const st = useSettings.getState();
      const draft = await generateSparkProfile(st, {
        charName: userName || 'Me',
        description: st.userDescription || '',
        personality: '',
        scenario: '',
        tags: [],
        skin: 'spark',
        mode: 'persona',
        userName: userName || 'Me',
        idea: aiIdea.trim() || undefined,
      });
      if (draft.bio) setBio(draft.bio);
      if (draft.interests.length > 0) setInterests(draft.interests.join(', '));
      if (draft.age != null && !ageText.trim()) setAgeText(String(draft.age));
      toast('Draft ready — tweak it and save', 'ok');
    } catch (err) {
      setAiErr(errorMessage(err));
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4" data-testid="spark-profile-tab">
      <div className="mx-auto w-full max-w-[720px] space-y-4 pb-4">
        {/* you */}
        <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
          <div className="flex items-center gap-3.5">
            <div className="relative">
              <div className="h-[76px] w-[76px] overflow-hidden rounded-[24px] border-2 border-white/15 bg-[#141420]">
                {userAvatar ? (
                  <img src={userAvatar} alt={userName || 'You'} className="h-full w-full object-cover" />
                ) : (
                  <div
                    className="grid h-full w-full place-items-center text-2xl font-semibold text-white/90"
                    style={{ background: SKIN_GRADIENT.spark }}
                  >
                    {(userName.trim()[0] ?? '?').toUpperCase()}
                  </div>
                )}
              </div>
              <span className="absolute -right-1.5 -bottom-1.5 grid h-7 w-7 place-items-center rounded-full border-2 border-[#0f0f1b] text-white" style={{ background: SKIN_GRADIENT.spark }}>
                <Flame size={13} aria-hidden />
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold tracking-[0.22em] text-zinc-500 uppercase">Your profile</div>
              <div className="font-display truncate text-xl font-semibold text-white">{userName.trim() || 'Traveler'}</div>
              <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                Your name and photo come from Settings → Persona. Edit them there to change how matches see you.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { label: 'matches', value: stats.matches, icon: <Heart size={13} /> },
              { label: 'liked', value: stats.liked, icon: <Flame size={13} /> },
              { label: 'passed', value: stats.passed, icon: <Trash2 size={13} /> },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl border border-white/[0.06] bg-black/20 px-3 py-2.5 text-center">
                <div className="font-display text-xl font-semibold text-white">{s.value}</div>
                <div className="mt-0.5 flex items-center justify-center gap-1 text-[10px] tracking-wide text-zinc-500 uppercase">
                  {s.icon} {s.label}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-[92px_1fr] gap-2">
              <label className="block">
                <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Age</span>
                <input
                  value={ageText}
                  onChange={(e) => setAgeText(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                  inputMode="numeric"
                  placeholder="—"
                  aria-label="Your Spark age"
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">City / place</span>
                <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Prague" aria-label="Your Spark city" className={inputCls} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Bio</span>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={3}
                placeholder="A line or two about you — the version you'd actually put on a dating app."
                aria-label="Your Spark bio"
                className={textareaCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Interests</span>
              <input
                value={interests}
                onChange={(e) => setInterests(e.target.value)}
                placeholder="coffee, bad jokes, long walks (comma separated)"
                aria-label="Your Spark interests"
                className={inputCls}
              />
            </label>
            <div className="rounded-2xl border border-white/10 bg-black/25 p-3">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-wide text-zinc-300 uppercase">
                <Sparkles size={13} /> Write my bio with AI
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-zinc-500">
                Drafts your bio and interests from your persona description. Edit them, then save.
              </p>
              <input
                value={aiIdea}
                onChange={(e) => setAiIdea(e.target.value)}
                aria-label="AI bio idea"
                placeholder="Optional hint — e.g. funnier, more mysterious…"
                className="mt-2 h-9 w-full rounded-xl border border-white/10 bg-black/25 px-3 text-[12.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/25"
              />
              <button
                type="button"
                aria-label="Write my bio with AI"
                disabled={aiBusy}
                onClick={() => void runPersonaAi()}
                className="tap-highlight mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.06] text-xs font-medium text-zinc-100 hover:bg-white/[0.1] disabled:opacity-50"
              >
                {aiBusy ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Writing…
                  </>
                ) : (
                  <>
                    <Sparkles size={13} /> Write my bio with AI
                  </>
                )}
              </button>
              {aiErr && <p className="mt-1.5 text-[11px] leading-snug text-rose-300">{aiErr}</p>}
            </div>
            <button
              type="button"
              onClick={saveProfile}
              className="gradient-accent glow-accent tap-highlight flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white"
            >
              <Sparkles size={15} /> Save my profile
            </button>
          </div>
        </section>

        {/* matching behaviour */}
        <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
          <h3 className="font-display text-base font-semibold text-white">When you don’t reply</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
            Matches can text you on their own — a follow-up if you leave them on read, or a hello hours later when you come back.
          </p>
          <div className="mt-3 space-y-3">
            <Toggle
              checked={spark.doubleText}
              onChange={(v) => patchCfg({ doubleText: v })}
              label="Let matches double-text"
              hint="They send their own follow-ups while you’re silent (they never guilt-trip you)."
            />
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm text-zinc-200">Wait before a follow-up</div>
                <div className="text-[11px] text-zinc-500">Seconds of silence before they text again (20–1800).</div>
              </div>
              <NumInput
                value={spark.doubleTextDelay}
                onCommit={(v) => patchCfg({ doubleTextDelay: v })}
                min={20}
                max={1800}
                ariaLabel="Spark follow-up delay"
                className="w-20"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm text-zinc-200">Max unanswered follow-ups</div>
                <div className="text-[11px] text-zinc-500">Then they leave the ball in your court (1–5).</div>
              </div>
              <NumInput
                value={spark.maxFollows}
                onCommit={(v) => patchCfg({ maxFollows: v })}
                min={1}
                max={5}
                ariaLabel="Spark max follow-ups"
                className="w-16"
              />
            </div>
          </div>
        </section>

        {/* models & connections */}
        <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
          <h3 className="font-display text-base font-semibold text-white">Models &amp; connections</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
            Which connection profile (and optional model) each Spark job runs on. Blank = same as your chat connection.
          </p>
          <div className="mt-3 space-y-4">
            <div>
              <div className="mb-1.5 text-[10.5px] font-semibold tracking-wide text-zinc-400 uppercase">
                Spark chat — openers, replies, follow-ups
              </div>
              <RoutePicker task="spark" title="Spark chat" />
            </div>
            <div className="border-t border-white/[0.06] pt-3">
              <div className="mb-1.5 text-[10.5px] font-semibold tracking-wide text-zinc-400 uppercase">
                AI profile writer
              </div>
              <RoutePicker task="sparkProfile" title="Profile writer" />
            </div>
            <div className="border-t border-white/[0.06] pt-3">
              <div className="mb-1.5 text-[10.5px] font-semibold tracking-wide text-zinc-400 uppercase">
                Hidden status tracker
              </div>
              <RoutePicker task="sparkStatus" title="Status tracker" />
            </div>
          </div>
        </section>

        {/* hidden status */}
        <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
          <h3 className="font-display text-base font-semibold text-white">Hidden status tracking</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-500">
            After every reply a small side request updates what the character really thinks of you — interest, trust,
            mood, red flags and a secret note. It steers how they text (warm up, cool off, hold back); the numbers never
            appear in the chat. You can peek at it when you turn on “Reveal”.
          </p>
          <div className="mt-3 space-y-3.5">
            <Toggle
              checked={spark.statusEnabled !== false}
              onChange={(v) => patchCfg({ statusEnabled: v })}
              label="Track hidden status"
              hint="Runs on the Status tracker connection after each delivered reply. Off = no extra calls and no status steering."
            />
            <Toggle
              checked={spark.showStatus === true}
              onChange={(v) => patchCfg({ showStatus: v })}
              label="Reveal hidden status in chat"
              hint="Adds a pulse button in the chat header: interest & trust bars, mood, stage, red flags and secret notes."
            />
            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Tracker prompt</span>
              <textarea
                value={spark.statusPrompt || ''}
                onChange={(e) => patchCfg({ statusPrompt: e.target.value })}
                rows={5}
                aria-label="Status tracker prompt"
                className={textareaCls}
              />
              <span className="mt-1 block text-[10.5px] text-zinc-500">{'{{char}} and {{user}} are substituted with the match’s names.'}</span>
            </label>
          </div>
        </section>

        {/* deck */}
        <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-white">The deck</h3>
              <p className="mt-1 text-[11.5px] text-zinc-500">{stats.liked + stats.passed} cards swiped so far.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetDeck();
                toast('Deck shuffled — everyone is back', 'ok');
                setTab('discover');
              }}
              className="tap-highlight flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 text-xs font-medium text-zinc-100 hover:bg-white/[0.1]"
            >
              <RotateCcw size={13} /> Shuffle deck
            </button>
          </div>
        </section>

        {/* how it works */}
        <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
          <h3 className="font-display text-base font-semibold text-white">How Spark works</h3>
          <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-zinc-400">
            <li>• Every character card becomes a dating profile — basics are guessed from the card so the deck works right away; the first time you match, the AI reads the whole card and writes the full profile (a longer, richer bio) for that match, keeping private facts hidden for the character to reveal slowly. You can edit everything via the card’s ⓘ → Edit.</li>
            <li>• It’s a multiverse app: a modern card gets Spark, a medieval one gets the Looking Glass, a space-age one gets NovaLink. Same mechanic, different flavour.</li>
            <li>• Chat is plain texting — short bubbles, emojis, imagined photos and voice notes. No narration, no asterisks, no actions.</li>
            <li>• Your normal roleplay chats are untouched: Spark conversations live in their own list.</li>
          </ul>
        </section>

        <button
          type="button"
          onClick={() => closeAll()}
          className="tap-highlight h-11 w-full rounded-2xl border border-white/10 bg-white/[0.03] text-sm font-medium text-zinc-300 hover:bg-white/[0.07]"
        >
          Back to Everquill
        </button>
      </div>
    </div>
  );
}
