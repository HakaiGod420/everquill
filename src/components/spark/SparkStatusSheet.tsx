import { useState } from 'react';
import { ChevronLeft, HeartPulse, Loader2, RefreshCw } from 'lucide-react';
import type { SparkSkin, SparkStatus } from '../../types';
import {
  SPARK_STAGE_LABEL,
  deriveProfile,
  effectiveSparkStatus,
  personaFromSettings,
  statusBand,
} from '../../lib/spark';
import { cx, errorMessage, formatRelative } from '../../lib/util';
import { useLibrary } from '../../store/library';
import { useSettings } from '../../store/settings';
import { useSpark } from '../../store/spark';
import { useUi } from '../../store/ui';
import { SKIN_SOFT } from './SparkVisuals';

/* ------------------------------------------------------------------ */
/* Hidden match status — what they really think (interest, trust, …)   */
/* ------------------------------------------------------------------ */

export function SparkStatusSheet({ chatId, onClose }: { chatId: string; onClose: () => void }) {
  const chat = useLibrary((s) => s.chats.find((c) => c.id === chatId));
  const char = useLibrary((s) => s.cards.find((c) => c.id === chat?.characterId));
  const settings = useSettings();
  const updateStatus = useSpark((s) => s.updateStatus);
  const toast = useUi((s) => s.toast);
  const [busy, setBusy] = useState(false);

  if (!chat || !char) return null;
  const profile = deriveProfile(char);
  const skin: SparkSkin = profile.skin ?? 'spark';
  const persona = personaFromSettings(settings);
  const st: SparkStatus = chat.spark?.status ?? effectiveSparkStatus(chat, char.id, profile, persona);
  const enabled = settings.spark?.statusEnabled !== false;

  const refresh = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await updateStatus(chatId, { manual: true });
      toast('Status refreshed', 'ok');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[#0a0a14]" data-testid="spark-status-sheet">
      <header className="flex shrink-0 items-center gap-2 border-b border-white/[0.07] py-2.5 pr-14 pl-2.5">
        <button
          type="button"
          aria-label="Close status"
          onClick={onClose}
          className="grid h-9 w-9 place-items-center rounded-xl text-zinc-300 hover:bg-white/10 hover:text-white"
        >
          <ChevronLeft size={20} />
        </button>
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-rose-200"
          style={{ background: SKIN_SOFT[skin] }}
        >
          <HeartPulse size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-display truncate text-[15px] font-semibold text-white">Hidden status</div>
          <div className="truncate text-[10.5px] text-zinc-500">{char.name}’s private read on you</div>
        </div>
        <button
          type="button"
          aria-label="Refresh match status"
          title="Update now"
          disabled={busy}
          onClick={() => void refresh()}
          className="tap-highlight flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          {busy ? 'Reading…' : 'Refresh'}
        </button>
      </header>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto w-full max-w-[560px] space-y-4 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] font-medium text-white" style={{ background: SKIN_SOFT[skin] }}>
              Stage · {SPARK_STAGE_LABEL[st.stage] ?? st.stage}
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-300">
              mood · {st.mood || 'neutral'}
            </span>
            <span className="ml-auto text-[10px] text-zinc-500">
              {st.source === 'seed' ? 'starting point' : `updated ${formatRelative(st.updatedAt)}`}
            </span>
          </div>

          <section className="space-y-4 rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
            <Meter label={`Interest in you`} value={st.interest} from="#ff4d6d" to="#ffb347" />
            <Meter label={`Trust`} value={st.trust} from="#38bdf8" to="#a78bfa" />
          </section>

          <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
            <h3 className="text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">Red flags noticed</h3>
            {st.redFlags.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {st.redFlags.map((f) => (
                  <span key={f} className="rounded-full border border-rose-400/25 bg-rose-500/10 px-2.5 py-1 text-[11.5px] text-rose-200">
                    🚩 {f}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-[12.5px] text-zinc-400">None yet — {char.name} is still forming an opinion.</p>
            )}
          </section>

          <section className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
            <h3 className="text-[10px] font-semibold tracking-[0.2em] text-zinc-500 uppercase">
              What {char.name} secretly thinks
            </h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-200 italic">{st.notes || '—'}</p>
          </section>

          <p className={cx('rounded-2xl border px-3 py-2.5 text-[11px] leading-relaxed', enabled ? 'border-white/[0.06] bg-white/[0.02] text-zinc-500' : 'border-amber-400/20 bg-amber-400/[0.07] text-amber-100/85')}>
            {enabled
              ? `Updated in the background after each reply on the Status tracker connection. It steers how ${char.name} texts — interest, trust and mood change their tone — but the numbers never appear in the chat.`
              : 'Status tracking is switched off in Spark → Profile, so this is only a starting point and nothing refreshes it. Turn it on to let the status steer the chat.'}
          </p>
        </div>
      </div>
    </div>
  );
}

function Meter({ label, value, from, to }: { label: string; value: number; from: string; to: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12.5px] font-medium text-zinc-200">{label}</span>
        <span className="text-[11px] text-zinc-400">
          {v}/100 · {statusBand(v)}
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/[0.07]">
        <div className="h-full rounded-full transition-all" style={{ width: `${v}%`, background: `linear-gradient(90deg, ${from}, ${to})` }} />
      </div>
    </div>
  );
}
