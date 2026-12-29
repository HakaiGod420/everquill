import { useState } from 'react';
import { ChevronLeft, Loader2, MapPin, Pencil, Sparkles } from 'lucide-react';
import type { SparkSkin } from '../../types';
import { SPARK_SKIN_IDS, SPARK_SKINS, deriveProfile, distanceLabel, generateSparkProfile } from '../../lib/spark';
import { useLibrary } from '../../store/library';
import { useSettings } from '../../store/settings';
import { useSpark } from '../../store/spark';
import { inputCls, textareaCls } from '../ui';
import { cx, errorMessage } from '../../lib/util';
import { SkinGlyph, SparkPhoto, SKIN_SOFT } from './SparkVisuals';

/* ------------------------------------------------------------------ */
/* Full dating profile sheet (view + edit) for one card                */
/* ------------------------------------------------------------------ */

export function SparkProfileSheet() {
  const charId = useSpark((s) => s.profileOf);
  const edit = useSpark((s) => s.profileEdit);
  const closeProfile = useSpark((s) => s.closeProfile);
  const openProfile = useSpark((s) => s.openProfile);
  const updateProfile = useSpark((s) => s.updateProfile);
  const char = useLibrary((s) => s.cards.find((c) => c.id === charId));

  const [ageText, setAgeText] = useState('');
  const [tagline, setTagline] = useState('');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState('');
  const [lookingFor, setLookingFor] = useState('');
  const [hiddenFacts, setHiddenFacts] = useState('');
  const [skin, setSkin] = useState<SparkSkin>('spark');
  const [seeded, setSeeded] = useState<string | null>(null);
  const [aiIdea, setAiIdea] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiErr, setAiErr] = useState('');

  if (!charId || !char) return null;
  const profile = deriveProfile(char);
  const activeSkin = profile.skin ?? 'spark';
  const info = SPARK_SKINS[activeSkin];
  const dist = distanceLabel(char.id, profile);

  // seed the edit form the first time the edit view opens for this card
  if (edit && seeded !== charId) {
    setSeeded(charId);
    setAgeText(profile.age != null ? String(profile.age) : '');
    setTagline(profile.tagline);
    setBio(profile.bio);
    setInterests(profile.interests.join(', '));
    setLookingFor(profile.lookingFor);
    setHiddenFacts(profile.hidden ?? '');
    setSkin(activeSkin);
  }
  if (!edit && seeded !== null) setSeeded(null);

  const runAi = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setAiErr('');
    try {
      const draft = await generateSparkProfile(useSettings.getState(), {
        charName: char.name,
        description: char.description,
        personality: char.personality,
        scenario: char.scenario,
        tags: char.tags,
        skin,
        mode: 'card',
        idea: aiIdea.trim() || undefined,
      });
      if (draft.age != null) setAgeText(String(draft.age));
      if (draft.tagline) setTagline(draft.tagline);
      if (draft.bio) setBio(draft.bio);
      if (draft.interests.length > 0) setInterests(draft.interests.join(', '));
      if (draft.lookingFor) setLookingFor(draft.lookingFor);
      if (draft.hidden) setHiddenFacts(draft.hidden);
    } catch (err) {
      setAiErr(errorMessage(err));
    } finally {
      setAiBusy(false);
    }
  };

  const save = async () => {
    const n = Number(ageText.replace(/[^\d]/g, ''));
    const age = Number.isFinite(n) && n >= 18 && n <= 5000 ? n : null;
    await updateProfile(char.id, {
      age,
      tagline: tagline.trim().slice(0, 60),
      bio: bio.trim().slice(0, 600),
      interests: interests
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8),
      lookingFor: lookingFor.trim().slice(0, 120),
      hidden: hiddenFacts.trim().slice(0, 800) || undefined,
      skin,
    });
    closeProfile();
  };

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#0a0a14]" data-testid="spark-profile-sheet">
      {edit ? (
        <>
          <header className="flex shrink-0 items-center gap-2 border-b border-white/[0.07] px-3 py-3">
            <button
              type="button"
              aria-label="Back to profile"
              onClick={() => openProfile(char.id, false)}
              className="grid h-9 w-9 place-items-center rounded-xl text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <ChevronLeft size={20} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="font-display text-base font-semibold text-white">Edit {char.name}’s profile</div>
              <div className="text-[10.5px] text-zinc-500">Only used in Spark — the character card itself is unchanged.</div>
            </div>
          </header>
          <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {/* AI writer — drafts the whole profile from the card (+ optional hint) */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-wide text-zinc-300 uppercase">
                <Sparkles size={13} /> Write profile with AI
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-zinc-500">
                Drafts headline, bio, interests and “looking for” from {char.name}’s card (and your hint). You can edit everything before saving.
              </p>
              <textarea
                value={aiIdea}
                onChange={(e) => setAiIdea(e.target.value)}
                rows={2}
                aria-label="AI profile idea"
                placeholder="Optional hint — e.g. make her funnier, more mysterious, mention the dragon…"
                className="mt-2 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[12.5px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/25"
                style={{ resize: 'none' }}
              />
              <button
                type="button"
                aria-label="Write profile with AI"
                disabled={aiBusy}
                onClick={() => void runAi()}
                className="gradient-accent glow-accent tap-highlight mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-white disabled:opacity-60"
              >
                {aiBusy ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Writing…
                  </>
                ) : (
                  <>
                    <Sparkles size={14} /> Write profile with AI
                  </>
                )}
              </button>
              {aiErr && <p className="mt-1.5 text-[11px] leading-snug text-rose-300">{aiErr}</p>}
            </div>
            <div className="grid grid-cols-[92px_1fr] gap-2">
              <label className="block">
                <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Age</span>
                <input
                  value={ageText}
                  onChange={(e) => setAgeText(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                  inputMode="numeric"
                  aria-label="Dating profile age"
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Headline</span>
                <input value={tagline} onChange={(e) => setTagline(e.target.value)} aria-label="Dating profile headline" className={inputCls} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Bio</span>
              <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={4} aria-label="Dating profile bio" className={textareaCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Interests</span>
              <input
                value={interests}
                onChange={(e) => setInterests(e.target.value)}
                placeholder="comma separated"
                aria-label="Dating profile interests"
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Looking for</span>
              <input value={lookingFor} onChange={(e) => setLookingFor(e.target.value)} aria-label="Dating profile looking for" className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">
                Hidden facts — not shown on their profile
              </span>
              <textarea
                value={hiddenFacts}
                onChange={(e) => setHiddenFacts(e.target.value)}
                rows={3}
                placeholder="Secrets, backstory, true nature… the AI keeps these in mind but the character only lets them out slowly, as trust grows."
                aria-label="Dating profile hidden facts"
                className={textareaCls}
              />
              <span className="mt-1 block text-[10.5px] leading-relaxed text-zinc-500">
                Private: never displayed publicly. The chat prompt uses it so the character has depth and reveals things at their own pace.
              </span>
            </label>
            <div>
              <span className="mb-1.5 block text-[10.5px] font-medium tracking-wide text-zinc-500 uppercase">Which app do they see?</span>
              <div className="grid grid-cols-3 gap-2">
                {SPARK_SKIN_IDS.map((id) => {
                  const inf = SPARK_SKINS[id];
                  const on = skin === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={on}
                      aria-label={`App skin ${inf.name}`}
                      onClick={() => setSkin(id)}
                      className={cx(
                        'tap-highlight rounded-2xl border px-2 py-2.5 text-center',
                        on ? 'border-white/40 bg-white/[0.1]' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]',
                      )}
                    >
                      <div className="flex justify-center text-zinc-200" aria-hidden>
                        <SkinGlyph skin={id} size={18} />
                      </div>
                      <div className="mt-0.5 truncate text-[11px] font-medium text-zinc-100">{inf.name}</div>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-zinc-500">
                Spark = modern phone app · Looking Glass = medieval / fantasy mirror · NovaLink = far-future link.
              </p>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => openProfile(char.id, false)}
                className="tap-highlight h-11 flex-1 rounded-2xl border border-white/10 bg-white/[0.04] text-sm font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                className="gradient-accent glow-accent tap-highlight h-11 flex-1 rounded-2xl text-sm font-semibold text-white"
              >
                Save profile
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="relative h-[44%] min-h-[210px] shrink-0">
            <SparkPhoto name={char.name} src={char.avatar} skin={activeSkin} className="absolute inset-0 h-full w-full" textClass="text-7xl" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0a0a14] via-[#0a0a14]/25 to-black/30" />
            <button
              type="button"
              aria-label="Close profile"
              onClick={closeProfile}
              className="absolute top-3 left-3 grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur hover:bg-black/70"
            >
              <ChevronLeft size={19} />
            </button>
            <button
              type="button"
              aria-label="Edit dating profile"
              title="Edit profile"
              onClick={() => openProfile(char.id, true)}
              className="absolute top-3 right-14 flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 text-[11.5px] font-medium text-white backdrop-blur hover:bg-black/70"
            >
              <Pencil size={13} /> Edit
            </button>
            <div className="absolute inset-x-0 bottom-0 p-4">
              <div className="flex items-center gap-2">
                <span
                  className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium text-white/90"
                  style={{ background: SKIN_SOFT[activeSkin] }}
                >
                  <SkinGlyph skin={activeSkin} size={12} /> via {info.name}
                </span>
                <span className="flex items-center gap-1 rounded-full bg-white/10 px-2 py-1 text-[10px] text-white/80 backdrop-blur">
                  <MapPin size={10} /> {dist}
                </span>
              </div>
              <h2 className="font-display mt-2 text-[30px] leading-none font-semibold tracking-tight text-white">
                {char.name}
                {profile.age ? <span className="font-normal text-white/75">, {profile.age}</span> : null}
              </h2>
              {profile.tagline && <p className="mt-1 text-[12.5px] text-white/80">{profile.tagline}</p>}
            </div>
          </div>
          <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
            <section>
              <h3 className="text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">About</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed whitespace-pre-wrap text-zinc-200">{profile.bio}</p>
            </section>
            {profile.interests.length > 0 && (
              <section>
                <h3 className="text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">Interests</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {profile.interests.map((it) => (
                    <span
                      key={it}
                      className="rounded-full border border-white/10 px-2.5 py-1 text-[11.5px] text-zinc-200"
                      style={{ background: SKIN_SOFT[activeSkin] }}
                    >
                      {it}
                    </span>
                  ))}
                </div>
              </section>
            )}
            {profile.lookingFor && (
              <section>
                <h3 className="text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">Looking for</h3>
                <p className="mt-1.5 text-[13px] text-zinc-200">{profile.lookingFor}</p>
              </section>
            )}
            <p className="rounded-2xl border border-white/[0.06] bg-white/[0.03] px-3 py-2.5 text-[11px] leading-relaxed text-zinc-500">
              Profile guessed from the character card — edit anything here and it’s saved with the card for Spark only.
              <span className="mt-1 flex items-center gap-1.5 text-[10px] text-zinc-600">
                <SkinGlyph skin={activeSkin} size={11} /> {info.tagline}
              </span>
            </p>
          </div>
        </>
      )}
    </div>
  );
}
