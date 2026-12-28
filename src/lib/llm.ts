import type { Connection, PromptMessage, Settings, TaskRoute } from '../types';
import { OPENROUTER_URL, newConnection } from './presets';
import { errorMessage, formatPrice } from './util';

export interface LlmTarget {
  provider: Connection['provider'];
  baseUrl: string;
  apiKey: string;
  model: string;
  connectionId: string;
  connectionName: string;
}

/** The connection used for chat (falls back to the first one if the id is stale). */
export function activeConnection(settings: Settings): Connection {
  const list = Array.isArray(settings.connections) ? settings.connections : [];
  return (
    list.find((c) => c.id === settings.activeConnectionId) ??
    list[0] ??
    newConnection({ id: 'conn_none', name: 'Connection' })
  );
}

/**
 * Resolves which endpoint + model a request should use.
 * A task route (e.g. Story recap) can name another connection and/or override the model on it;
 * without a route — or when the route's connection is gone — the active chat connection is used.
 */
export function resolveTarget(settings: Settings, route?: TaskRoute | null): LlmTarget {
  const routed = route?.connectionId ? settings.connections.find((c) => c.id === route.connectionId) : undefined;
  const conn = routed ?? activeConnection(settings);
  const fallback = conn.provider === 'openrouter' ? OPENROUTER_URL : '';
  return {
    provider: conn.provider,
    baseUrl: (conn.baseUrl || fallback).replace(/\/+$/, ''),
    apiKey: conn.apiKey.trim(),
    model: ((route?.model ?? '').trim() || conn.model || '').trim(),
    connectionId: conn.id,
    connectionName: conn.name || 'Connection',
  };
}

/**
 * Extra reply tokens a reasoning setting may need on top of the visible answer. Some models are
 * required to think before they answer (reasoning cannot be switched off) — their thinking tokens count
 * against max_tokens, so background jobs (recaps, stats/tracker updates, greeting writer) add this
 * headroom. Off = 0; Auto = model decides (1 200 headroom); a thinking budget wins over the effort.
 */
export function reasoningHeadroom(settings: Pick<Settings, 'reasoningEffort' | 'thinkingBudget'>): number {
  const budget = Math.max(0, Math.round(Number(settings.thinkingBudget) || 0));
  if (budget > 0) return budget;
  const effort = settings.reasoningEffort || 'auto';
  return effort === 'off' ? 0 : effort === 'auto' ? 1200 : effort === 'minimal' ? 800 : effort === 'low' ? 1400 : effort === 'medium' ? 2400 : 3600;
}

function isLocal(url: string): boolean {
  return /localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|\.local\b/i.test(url);
}

function headersFor(target: LlmTarget): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (target.apiKey) h.Authorization = `Bearer ${target.apiKey}`;
  if (target.provider === 'openrouter' && !isLocal(target.baseUrl)) {
    h['HTTP-Referer'] = typeof location !== 'undefined' ? location.origin : 'https://everquill.local';
    h['X-Title'] = 'Everquill';
  }
  return h;
}

function describeApiError(err: unknown): string {
  if (!err) return 'Unknown API error';
  if (typeof err === 'string') return err;
  const e = err as Record<string, any>;
  let msg = typeof e.message === 'string' ? e.message : typeof e.code === 'string' ? e.code : JSON.stringify(err);
  const raw = e.metadata?.raw;
  if (typeof raw === 'string' && raw && !msg.includes(raw)) {
    msg += ` (${raw.length > 220 ? raw.slice(0, 220) + '…' : raw})`;
  }
  return msg;
}

export function describeHttpError(status: number, text: string): string {
  let detail = text.slice(0, 500);
  try {
    const j = JSON.parse(text);
    detail = describeApiError(j.error ?? j);
  } catch {
    /* keep raw */
  }
  if (status === 401) return `Unauthorized (401) — check the API key. ${detail}`;
  if (status === 402) return `Payment required (402) — OpenRouter credits may be exhausted. ${detail}`;
  if (status === 403) return `Forbidden (403). ${detail}`;
  if (status === 404) return `Not found (404) — check the base URL and model id. ${detail}`;
  if (status === 429) return `Rate limited (429) — slow down or try another model. ${detail}`;
  if (status >= 500) return `Provider error (${status}) — try again or pick another model. ${detail}`;
  return `Request failed (${status}): ${detail}`;
}

function usageFrom(data: any) {
  if (!data || typeof data.usage !== 'object' || !data.usage) return undefined;
  return {
    promptTokens: typeof data.usage.prompt_tokens === 'number' ? data.usage.prompt_tokens : undefined,
    completionTokens: typeof data.usage.completion_tokens === 'number' ? data.usage.completion_tokens : undefined,
  };
}

export interface GenerateOptions {
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onReasoning?: (text: string) => void;
  /** Task route to use instead of the active chat connection (Story recap passes settings.taskRoutes.summarize). */
  route?: TaskRoute | null;
}

/**
 * Builds the JSON body for /chat/completions. Exported so tests can pin the exact wire format.
 * Reasoning effort is an OpenRouter unified parameter (`reasoning: { effort }`); other OpenAI-compatible
 * servers reject unknown top-level params on some versions, so it is only sent for OpenRouter connections.
 */
export function buildRequestBody(
  settings: Settings,
  messages: PromptMessage[],
  route?: TaskRoute | null,
): Record<string, unknown> {
  const target = resolveTarget(settings, route);
  const g = settings.generation;
  const body: Record<string, unknown> = {
    model: target.model,
    messages,
    stream: settings.stream,
    temperature: g.temperature,
    top_p: g.topP,
    max_tokens: Math.round(g.maxTokens),
  };
  if (g.presencePenalty) body.presence_penalty = g.presencePenalty;
  if (g.frequencyPenalty) body.frequency_penalty = g.frequencyPenalty;
  if (settings.stream && target.baseUrl.includes('openrouter.ai')) body.stream_options = { include_usage: true };

  const effort = settings.reasoningEffort ?? 'auto';
  const budget = Math.max(0, Math.round(settings.thinkingBudget ?? 0));
  if (target.provider === 'openrouter') {
    // OpenRouter unified reasoning object. effort and max_tokens are mutually exclusive: sending both makes
    // the request fail ("only one of reasoning.effort / reasoning.max_tokens can be specified"), so an
    // explicit token budget replaces the effort level; `off` always wins and never gets a budget.
    const reasoning: { effort?: string; max_tokens?: number } = {};
    if (effort === 'off') reasoning.effort = 'none';
    else if (budget > 0) reasoning.max_tokens = budget;
    else if (effort !== 'auto') reasoning.effort = effort;
    if (reasoning.effort !== undefined || reasoning.max_tokens !== undefined) body.reasoning = reasoning;
  }
  return body;
}

/** Explains an empty reply — the usual cause is reasoning spending the whole Max reply tokens budget. */
export function emptyReplyError(reasoning: string, finishReason: string | null): Error {
  if (finishReason === 'length') {
    return new Error(
      'The model ran out of reply tokens before writing an answer — its thinking used them up. Raise “Max reply tokens” in Settings → Generation (2400 or more) or lower “Reasoning effort”.',
    );
  }
  if (reasoning.trim()) {
    return new Error(
      'The model sent its thinking but no reply text. Lower “Reasoning effort”, raise “Max reply tokens”, or try another model.',
    );
  }
  return new Error(`The model returned an empty response${finishReason ? ` (finish reason: ${finishReason})` : ''}.`);
}

/** Calls the configured chat-completions endpoint (streaming SSE or plain JSON). */
export async function generateReply(
  settings: Settings,
  messages: PromptMessage[],
  opts: GenerateOptions = {},
): Promise<{ content: string; reasoning: string; finishReason: string | null; usage?: { promptTokens?: number; completionTokens?: number } }> {
  const target = resolveTarget(settings, opts.route);
  if (!target.model) {
    throw new Error(`No model selected for “${target.connectionName}”. Open Settings → Connection and choose a model.`);
  }
  if (target.provider === 'openrouter' && !target.apiKey) {
    throw new Error(`“${target.connectionName}” has no OpenRouter API key. Add it in Settings → Connection.`);
  }
  if (!target.baseUrl) throw new Error(`“${target.connectionName}” has no API base URL. Set it in Settings → Connection.`);

  const body = buildRequestBody(settings, messages, opts.route);

  let res: Response;
  try {
    res = await fetch(`${target.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: headersFor(target),
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new Error(
      `Could not reach ${target.baseUrl}. Check your connection, the base URL, and whether the server allows this origin (CORS). (${errorMessage(err)})`,
    );
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(describeHttpError(res.status, text));
  }

  const ctype = res.headers.get('content-type') ?? '';
  const wantsStream = settings.stream && !!res.body && !ctype.includes('application/json');

  if (!wantsStream) {
    const data = await res.json();
    if (data?.error) throw new Error(describeApiError(data.error));
    const choice = data?.choices?.[0];
    const message = choice?.message ?? {};
    const content = typeof message.content === 'string' ? message.content : '';
    const reasoning =
      typeof message.reasoning === 'string'
        ? message.reasoning
        : typeof message.reasoning_content === 'string'
          ? message.reasoning_content
          : '';
    if (content) opts.onDelta?.(content);
    if (reasoning) opts.onReasoning?.(reasoning);
    if (!content.trim() && (choice?.finish_reason === 'length' || reasoning.trim())) {
      throw emptyReplyError(reasoning, choice?.finish_reason ?? null);
    }
    if (!content && !reasoning && choice?.finish_reason) {
      throw new Error(`The model returned an empty response (finish reason: ${choice.finish_reason}).`);
    }
    return { content, reasoning, finishReason: choice?.finish_reason ?? null, usage: usageFrom(data) };
  }

  /* ---------- SSE stream ---------- */
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  let finishReason: string | null = null;
  let usage: { promptTokens?: number; completionTokens?: number } | undefined;
  let done = false;
  let streamError: Error | null = null;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(':')) return;
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload) return;
    if (payload === '[DONE]') {
      done = true;
      return;
    }
    let json: any;
    try {
      json = JSON.parse(payload);
    } catch {
      return;
    }
    if (json?.error) {
      streamError = new Error(describeApiError(json.error));
      done = true;
      return;
    }
    if (json?.usage) usage = usageFrom(json);
    const choice = json?.choices?.[0];
    if (!choice) return;
    const delta = choice.delta ?? choice.message ?? {};
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content;
      opts.onDelta?.(delta.content);
    }
    const r = delta.reasoning ?? delta.reasoning_content;
    if (typeof r === 'string' && r) {
      reasoning += r;
      opts.onReasoning?.(r);
    }
    if (choice.finish_reason) finishReason = String(choice.finish_reason);
  };

  try {
    while (!done) {
      const { value, done: streamDone } = await reader.read();
      if (streamDone) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        handleLine(line);
        if (done) break;
      }
      if (streamError) throw streamError;
    }
    if (!done && buffer.trim()) handleLine(buffer);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }
  if (streamError) throw streamError;
  // A stream can end cleanly with reasoning only (thinking ate the max_tokens budget) — never leave an
  // empty bubble behind; surface what happened instead.
  if (!content.trim()) throw emptyReplyError(reasoning, finishReason);
  return { content, reasoning, finishReason, usage };
}

function toModelInfo(m: any) {
  const id = String(m?.id ?? m?.name ?? '');
  const prompt = m?.pricing?.prompt ?? m?.pricing?.input ?? m?.input_price;
  const completion = m?.pricing?.completion ?? m?.pricing?.output ?? m?.output_price;
  const contextRaw = m?.context_length ?? m?.max_context ?? m?.context_window ?? m?.top_provider?.context_length;
  const context = Number(contextRaw);
  const mod =
    typeof m?.architecture?.modality === 'string'
      ? m.architecture.modality
      : Array.isArray(m?.input_modalities)
        ? m.input_modalities.join(',')
        : undefined;
  return {
    id,
    name: String(m?.name ?? m?.display_name ?? id),
    context: Number.isFinite(context) && context > 0 ? context : undefined,
    promptPrice: formatPrice(prompt),
    completionPrice: formatPrice(completion),
    modalities: mod,
  };
}

/** GET {baseUrl}/models for a connection (active one unless a route is passed). */
export async function fetchModels(settings: Settings, route?: TaskRoute | null) {
  const target = resolveTarget(settings, route);
  if (!target.baseUrl) throw new Error(`“${target.connectionName}” has no base URL yet. Set it in Settings → Connection.`);
  let res: Response;
  try {
    res = await fetch(`${target.baseUrl}/models`, { headers: headersFor(target) });
  } catch (err) {
    throw new Error(`Could not reach ${target.baseUrl}/models (${errorMessage(err)}).`);
  }
  if (!res.ok) throw new Error(describeHttpError(res.status, await res.text().catch(() => '')));
  const data = await res.json();
  const list: unknown[] = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
  return list.map(toModelInfo).filter((m) => m.id.length > 0);
}

export async function testConnection(settings: Settings, route?: TaskRoute | null): Promise<{ ok: boolean; message: string }> {
  try {
    const target = resolveTarget(settings, route);
    if (!target.baseUrl) return { ok: false, message: 'No base URL configured.' };
    if (target.provider === 'openrouter' && target.apiKey && target.baseUrl.includes('openrouter.ai')) {
      let res: Response;
      try {
        res = await fetch(`${target.baseUrl}/key`, { headers: headersFor(target) });
      } catch (err) {
        return { ok: false, message: `Network error: ${errorMessage(err)}` };
      }
      if (!res.ok) return { ok: false, message: describeHttpError(res.status, await res.text().catch(() => '')) };
      const json = await res.json().catch(() => ({}));
      const d = json?.data ?? {};
      const bits: string[] = [];
      if (d.label) bits.push(`key "${String(d.label).slice(0, 40)}"`);
      if (typeof d.usage === 'number') bits.push(`used $${d.usage.toFixed(2)}`);
      bits.push(d.limit === null || d.limit === undefined ? 'no hard limit' : `limit $${Number(d.limit).toFixed(2)}`);
      return { ok: true, message: `Connected · ${bits.join(' · ')}` };
    }
    if (target.provider === 'openrouter' && !target.apiKey) {
      return { ok: false, message: 'Add an OpenRouter API key first.' };
    }
    const models = await fetchModels(settings, route);
    return { ok: true, message: `Connected · ${models.length} model${models.length === 1 ? '' : 's'} available` };
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}
