// Everquill dev mock — an OpenAI-compatible chat server with streaming, used to test the app
// end-to-end without an OpenRouter key.  Usage: node tools/mock-llm.mjs   (port 8123)
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const LOG = join(here, 'mock-requests.jsonl');
const PORT = Number(process.env.MOCK_PORT || 8123);

const MODELS = [
  { id: 'mock/everquill-roleplay', name: 'Mock Roleplayer', context_length: 32768 },
  { id: 'mock/reasoner', name: 'Mock Reasoner (thinking)', context_length: 65536 },
  { id: 'mock/gamemaster', name: 'Mock Game Master', context_length: 32768 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function charNameFrom(system) {
  const m = /^(.+?)'s description:/m.exec(system);
  if (m) return m[1].trim().slice(0, 40);
  const gm = /You are the Game Master/.test(system);
  if (gm) return 'The Chronicler';
  return 'The Narrator';
}

function buildInnerReply(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const user = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n\n');
  const ids = [...system.matchAll(/-\s*id\s*"([^"]+)"\s*—\s*display name:\s*"([^"]+)"/g)].map((m) => ({ id: m[1], name: m[2] }));
  const self = ids[0] ?? { id: 'in1', name: 'Vesper' };
  const marker = 'Stage-1 reply to rewrite';
  const i = user.indexOf(marker);
  let stage = i >= 0 ? user.slice(i + marker.length) : user;
  const colon = stage.indexOf('\n');
  if (colon >= 0 && stage.slice(0, colon).startsWith(' (')) stage = stage.slice(colon + 1);
  stage = stage.trim();
  const para = stage.split(/\n\n/);
  const woven = [para[0] ?? stage, `{{inner:${self.name}}}*A cold voice beside her ear, unheard by anyone else.* “Look at you, shaking. Tell him the truth before I do.”{{/inner}} {{mind}}Not now. Please — not now.{{/mind}}`, para.slice(1).join('\n\n')]
    .filter(Boolean)
    .join('\n\n');
  const payload = {
    reply: woven,
    selves: [
      {
        id: self.id,
        presence: 'speak',
        actions: '*She leans in from behind the glass, a smile too sharp.*',
        speech: 'He is lying to you. You can feel it.',
        mood: 'covetous',
        outfit: 'a smoke-grey dress',
        location: 'behind the mirror',
        jealousy: 35,
        corruption: 10,
        feelings: 'jealous of how easily he breathes',
        personality: 'braver than her counterpart, with a cruel edge',
        memory: 'He said the words again.',
      },
    ],
  };
  return JSON.stringify(payload);
}

function buildSparkReply(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const nonSys = messages.filter((m) => m.role !== 'system');
  const lastUser = String(nonSys[nonSys.length - 1]?.content ?? '');
  const nameMatch = /texting (.+?) on /.exec(system);
  const userName = nameMatch ? nameMatch[1].trim() : 'you';
  const text = (t) => ({ text: t });
  if (/first message/i.test(lastUser) && /nobody has texted/i.test(system)) {
    return JSON.stringify({
      messages: [text(`hey ${userName} 👋 your profile actually made me stop scrolling`), text('so what does someone like you do for fun around here?')],
    });
  }
  if (/follow-up #/i.test(system)) {
    return JSON.stringify({ messages: [text('okay I’m just gonna say it — I had a good time talking to you 👀')] });
  }
  const burst = /BURST STYLE: (\w+)/.exec(system)?.[1] ?? '';
  if (burst === 'single') return JSON.stringify({ messages: [text('okay you have my attention 😏')] });
  if (burst === 'emoji') return JSON.stringify({ messages: [text('😏')] });
  if (burst === 'burst') {
    return JSON.stringify({
      messages: ['wait', 'no because', 'that’s actually kind of cute', 'ok moving on', 'what are you doing tonight?'].map(text),
    });
  }
  if (burst === 'long') {
    return JSON.stringify({
      messages: [
        text(
          'okay fine, a real answer: I was going to say something clever and then I reread your message and completely forgot it, which never happens to me. ' +
            'I keep a list of things I want to ask people and you just knocked three of them off in one text. ' +
            'So now I am sitting here, mildly annoyed that you are interesting, deciding what to ask you next. Tell me something nobody else knows about you — I promise I will act normal about it.',
        ),
      ],
    });
  }
  const assistants = messages.filter((m) => m.role === 'assistant').length;
  if (assistants === 1) {
    return JSON.stringify({
      messages: [
        text('haha okay that’s a good answer 😏'),
        { photo: { of: 'a mug of coffee on a windowsill, golden hour light', caption: 'my current situation. enjoy the view' } },
      ],
    });
  }
  if (assistants === 2) {
    return JSON.stringify({
      messages: [
        { voice: { text: 'so I was thinking about what you said and honestly? you might be right', sec: 7 } },
        text('what are you doing tonight?'),
      ],
    });
  }
  return JSON.stringify({
    messages: [text('noted 📝'), text('tell me something true and I’ll tell you something true back')],
  });
}

function buildSparkProfileReply(system, userText) {
  const persona = /^MODE: persona/m.test(system);
  const hint = /^Idea from me:\s*(.*)$/mi.exec(userText)?.[1]?.trim() ?? '';
  const flavoured = hint && hint !== '(none — surprise me)' ? ` (${hint.slice(0, 60)})` : '';
  if (persona) {
    return JSON.stringify({
      age: 29,
      tagline: 'will argue about maps',
      bio: `Chronic overthinker with a soft spot for long roads and stranger’s stories${flavoured}. I remember what you said three conversations ago — fair warning.`,
      interests: ['old maps', 'night trains', 'bad coffee', 'rainy windows'],
      lookingFor: 'someone with a good story',
      hidden: 'Has been lonely for a while and is pretending to be more casual than they feel. Keeps every ticket stub in a tin under the bed.',
    });
  }
  return JSON.stringify({
    age: 31,
    tagline: 'knight (recovering)',
    bio: `Sworn to a dead queen, excellent at brooding, better at keeping watch${flavoured}. Ask me about the scar — it's a boring story but I tell it well.`,
    interests: ['swordplay', 'old books', 'rainy taverns', 'stargazing', 'horses'],
    lookingFor: 'someone who can keep up',
    hidden: 'Quietly looking for a way out of his oath — and there is a crown in his saddlebag that he tells no one about.',
  });
}

function buildSparkStatusReply(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const user = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n\n');
  const im = /interest (\d+)\/100, trust (\d+)\/100/.exec(system);
  const interest = Math.min(100, (im ? Number(im[1]) : 55) + 4);
  const trust = Math.min(100, (im ? Number(im[2]) : 48) + 2);
  const lastLine = user.split('\n').filter((l) => /: /.test(l)).slice(-1)[0] ?? '';
  const rude = /\b(hate|stupid|shut up|idiot|boring)\b/i.test(lastLine);
  return JSON.stringify({
    interest: rude ? Math.max(0, interest - 8) : interest,
    trust: rude ? Math.max(0, trust - 6) : trust,
    mood: rude ? 'annoyed' : 'amused',
    redFlags: rude ? ['rude message'] : [],
    notes: rude ? 'That last message rubbed me the wrong way — I am reconsidering.' : `Their last text (${lastLine.slice(-60).trim() || 'hey'}) was actually funny; I want to know more.`,
  });
}

function buildReply(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const chat = messages.filter((m) => m.role !== 'system');
  const lastUser = [...chat].reverse().find((m) => m.role === 'user');
  const userText = (lastUser?.content || '').trim();
  const char = charNameFrom(system);
  const isGm = /Game Master|\[Game mechanics\]|DC 13/.test(system);
  const continuation = messages.some((m) => m.role === 'system' && /Continue .*last message/.test(m.content));
  const impersonate = messages.some((m) => m.role === 'system' && /Write .*next message only/.test(m.content));

  // Extension passes used by the mock for offline end-to-end tests
  if (/^\[Spark profile writer/m.test(system)) return buildSparkProfileReply(system, userText);
  if (/^\[Spark status tracker/m.test(system)) return buildSparkStatusReply(body);
  if (/^\[Spark dating app/m.test(system)) return buildSparkReply(body);
  if (/^\[Seduction planner\]/m.test(system) || /Seduction planner\]/m.test(system)) {
    return JSON.stringify({
      stage: 'courtship',
      progress: 34,
      resistance: 52,
      tactic: {
        name: 'Candlelit storm shelter',
        approach: 'Arrange a sudden downpour so there is only one dry doorway for two.',
        moves: ['mention the storm rolling in', 'offer your coat before they ask', 'stand close under the narrow awning'],
        risk: 'low',
        dark: false,
      },
      nextMove: 'When the rain hits, pull them under the narrow awning and hold the coat open without a word.',
      secretThought: 'I want them to owe me one small rescue tonight.',
    });
  }
  if (/inner-self pass/i.test(system)) return buildInnerReply(body);
  if (/^\[Private thoughts\]/m.test(system)) {
    return '**Stop it.** He is *too close* and my hands will not stop shaking — I should step back before he notices.';
  }

  if (impersonate) {
    return "[Impersonated draft] *I set the lantern down on the wet stone and take a slow breath.* “Alright. Start with what you were going to say before the bell rang.”";
  }
  if (continuation) {
    return '\n\n*She lets the silence stretch just long enough to be deliberate.* “There — that’s the part I wanted to hear.”';
  }

  const base = userText || 'the story so far';
  const quoted = base.length > 120 ? base.slice(0, 117) + '…' : base;

  const paragraphs = [];
  if (/\broll test\b/i.test(userText)) {
    paragraphs.push('*A pair of bone dice skitter across the tabletop.* The roll comes up `{{roll:2d6+1}}`.');
  }
  if (isGm) {
    paragraphs.push(
      `*The lantern gutters as ${char} leans over the map, one finger tracing the road north.* “You want to know what happened at the fair? Then listen carefully, because I will only say it once.”`,
      `[Insight check: 13 + 2 = 15 vs DC 13 — success] The merchant’s smile is a heartbeat too late, and his eyes keep drifting to the door behind you. He is expecting someone — and it is not you.`,
      `*He slides a folded paper across the boards and taps it twice.* “Take it to the **Bell and Candle** before midnight. Ask for the woman with the brass key. Tell her the river remembered her name.”`,
      'What do you do — ask about the letter, follow the merchant, or slip out and read it first?',
    );
  } else {
    paragraphs.push(
      `*${char} looks up at the sound of your voice, and for a moment the whole room seems to hold its breath — rain on the glass, the low complaint of the floorboards, the warm smell of lamp oil.* “${quoted.replace(/[*_`]/g, '')},” she echoes, testing the words like a coin against her teeth. “That’s a dangerous thing to say to me tonight.”`,
      `*She moves closer, slow and deliberate, one hand finding the edge of the table between you.* “Because I was hoping you’d say it. And hoping you wouldn’t.” Her voice drops, almost lost under the rain. “Tell me you meant it — and then tell me what you’re going to do about it.”`,
    );
    if (/mature|explicit|intimacy/i.test(system)) {
      paragraphs.push('*She lets the distance between you close to nothing at all.* “I’ve been patient,” she murmurs, “and patience is a kind of hunger.”');
    }
  }
  return paragraphs.join('\n\n');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

function sendJson(res, code, body) {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
  res.end(data);
}

const server = createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname.replace(/^\/v1/, '');

  if (req.method === 'GET' && path === '/models') {
    sendJson(res, 200, {
      object: 'list',
      data: MODELS.map((m) => ({ ...m, object: 'model', pricing: { prompt: '0', completion: '0' } })),
    });
    return;
  }

  if (req.method === 'GET' && path === '/key') {
    sendJson(res, 200, { data: { label: 'mock key', usage: 0.42, limit: null } });
    return;
  }

  if (req.method === 'POST' && path === '/chat/completions') {
    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      sendJson(res, 400, { error: { message: 'Invalid JSON body' } });
      return;
    }
    const reply = buildReply(body);
    const lastUser = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user')?.content ?? '';
    try {
      const fullSystem = (body.messages ?? []).filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      appendFileSync(
        LOG,
        JSON.stringify({
          at: new Date().toISOString(),
          model: body.model,
          stream: !!body.stream,
          temperature: body.temperature,
          max_tokens: body.max_tokens,
          reasoning: body.reasoning ?? null,
          lengthRule: (fullSystem.match(/at most \d+ words/) ?? [null])[0],
          burst: (fullSystem.match(/BURST STYLE: (\w+)/) ?? [null])[1],
          hasStatus: /\[Hidden status/.test(fullSystem),
          profileHidden: /HIDDEN FROM YOUR PROFILE/.test(fullSystem),
          messageCount: body.messages?.length ?? 0,
          roles: (body.messages ?? []).map((m) => m.role[0]).join(''),
          system: (body.messages ?? []).find((m) => m.role === 'system')?.content?.slice(0, 300) ?? '',
          lastUser: String(lastUser).slice(0, 200),
        }) + '\n',
      );
    } catch {
      /* logging is best effort */
    }

    const wantsThink = /reason/i.test(body.model ?? '');
    const effort = body.reasoning?.effort ?? 'auto';
    const thought = `The user wants a scene beat. Keep it in character, end on an opening. (reasoning effort: ${effort})`;
    if (!body.stream) {
      sendJson(res, 200, {
        id: 'chatcmpl-mock',
        object: 'chat.completion',
        model: body.model,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: reply,
              ...(wantsThink ? { reasoning: thought } : {}),
            },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 100 + (body.messages?.length ?? 0) * 40, completion_tokens: 120, total_tokens: 220 },
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    const chunk = (delta, finish = null) =>
      send({
        id: 'chatcmpl-mock',
        object: 'chat.completion.chunk',
        model: body.model,
        choices: [{ index: 0, delta, finish_reason: finish }],
      });

    res.write(': mock stream open\n\n');
    chunk({ role: 'assistant' });
    let aborted = false;
    req.on('close', () => {
      aborted = true;
    });

    if (wantsThink) {
      for (const word of thought.split(/(\s+)/)) {
        if (aborted) return;
        chunk({ reasoning: word });
        await sleep(8);
      }
    }

    const tokens = reply.match(/\S+\s*/g) ?? [reply];
    for (let i = 0; i < tokens.length; i++) {
      if (aborted) return;
      chunk({ content: tokens[i] });
      await sleep(6 + (i % 5) * 2);
      if (/^\[\w+\]$/.test(tokens[i].trim()) || tokens[i].trim().endsWith('.')) {
        // no-op: keeps paragraph rhythm natural enough for a mock
      }
    }
    chunk({}, 'stop');
    send({
      id: 'chatcmpl-mock',
      object: 'chat.completion.chunk',
      model: body.model,
      choices: [],
      usage: { prompt_tokens: 100 + (body.messages?.length ?? 0) * 40, completion_tokens: tokens.length, total_tokens: 220 + tokens.length },
    });
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }

  sendJson(res, 404, { error: { message: `Mock: no route for ${req.method} ${req.url}` } });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Everquill mock LLM listening on http://127.0.0.1:${PORT}/v1  (models: ${MODELS.map((m) => m.id).join(', ')})`);
});
