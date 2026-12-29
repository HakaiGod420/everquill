# Everquill — Roleplay Studio

[![CI](https://github.com/HakaiGod420/everquill/actions/workflows/ci.yml/badge.svg)](https://github.com/HakaiGod420/everquill/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)](https://vite.dev)
[![PWA](https://img.shields.io/badge/PWA-installable-5a0fc8)](public/manifest.webmanifest)

A local-first, roleplay-first character chat studio that runs your **SillyTavern character cards** in any modern
browser — phone, tablet or desktop — and talks to **OpenRouter** or any OpenAI-compatible API. Built with
React 19 + TypeScript + Tailwind CSS 4; ships as a static PWA you can also host from **Termux on Android**.

![Everquill — chat view with story recap and pinned trackers](docs/screenshots/02-chat-desktop.png)

```
Cards in (PNG / JSON)  →  prompt engine (presets · modules · lorebook · depth injections)  →  OpenRouter  →  story
            saved on your server in ./data (settings, cards, chats) — shared by every device
```

## Highlights

- **SillyTavern cards** — PNG (`chara` / `ccv3`) and JSON V1/V2/V3, alternate greetings, lorebooks, card-level
  system prompt, post-history instructions and depth prompts; export back to V2 JSON or PNG.
- **Roleplay-first prompt engine** — built-in presets, modular rules you can edit, reorder and enable per
  preset, world-info / lorebook with keyword, constant and depth entries, `{{user}}` / `{{char}}` macros and a
  post-history instruction slot.
- **Bring any model** — multiple connection profiles (OpenRouter, or custom OpenAI-compatible endpoints such as
  Ollama / LM Studio / vLLM), per-extension model routing, streaming, reasoning effort or thinking-token budget,
  reply-token limit, dialogue share and max words per reply.
- **Chat that stays usable** — streaming that does not hijack your scroll, swipe / regenerate, edit, continue,
  impersonate, new chats, bookmarks, token meter, character and user avatars with lightbox enlarge.
- **Optional extensions, off by default** — Story recap (numbered recaps that accumulate), RPG stats, Chat
  tracker and a deterministic formatting fix. Each has its own settings, its own model route, and turning one
  off never deletes data.
- **Spark — dating-app game mode** — your cards as dating profiles: swipe or pass, match, then chat like a real
  messaging app (short bubbles, emojis, imagined photos and voice notes; no narration, no asterisks). Multiverse
  skins: a modern card gets *Spark*, a medieval one *Looking Glass*, a space-age one *NovaLink*. Matches may
  double-text if you leave them on read.
- **Yours end to end** — server-side storage in `./data/*.json` shared by every device on your network, a
  browser-only fallback when hosted statically, backup / restore as JSON, and no telemetry.

## Screenshots

| Mobile chat — trackers, recap bubble, tinted dialogue | Expanded recap list |
|---|---|
| ![Chat on a phone](docs/screenshots/04-chat-phone.png) | ![Expanded recap list](docs/screenshots/05-recap-phone.png) |

| Desktop chat — recap bubble and pinned trackers | Trackers & RPG stats HUD |
|---|---|
| ![Chat on desktop](docs/screenshots/02-chat-desktop.png) | ![Trackers and RPG HUD](docs/screenshots/03-dashboard-desktop.png) |

**Extensions** — opt-in cards, each with its own model route and collapsible settings:

![Extensions settings](docs/screenshots/06-extensions-desktop.png)

**Character sheet → Greetings** — openings, swipes and the AI greeting writer:

![Character sheet — Greetings tab](docs/screenshots/07-character-greetings.png)

**Prompt & rules** — modular blocks, presets, depth injections, phone-friendly editor:

![Prompt and rules editor](docs/screenshots/08-prompt-rules.png)

**Welcome screen** — drop in a card or load the starter pack:

![Welcome screen](docs/screenshots/01-welcome-desktop.png)

> All screenshots use the bundled original demo character and generic placeholder data.

---

## Quick start

Requirements: **Node.js 20+** and npm.

```bash
git clone https://github.com/HakaiGod420/everquill.git
cd everquill
npm install
npm run build        # outputs dist/
npm run serve        # node server.mjs 8080  →  http://127.0.0.1:8080
```

or double-click **`start.bat`** (builds on first run, then serves on port 8080 and prints the LAN URL).

Open the page, click **Load starter pack** (or import your own cards), then:

1. **Settings → Connection** → the first connection is **OpenRouter**: paste an API key from
   [openrouter.ai/keys](https://openrouter.ai/keys), hit **Browse** and pick a model (search by name or id).
2. **Test connection** to confirm the key and see credits. To keep a second, cheaper key for summaries:
   **New connection** (name it, e.g. "OpenRouter cheap") — it won't replace your chat model — then open
   **Settings → Extensions → Story recap → Settings → Model for recaps** and pick it there.
3. Pick a character, write your first line. Everything is saved automatically as you go.

> Without a key you can still try the whole app against the bundled mock model:
> `node tools/mock-llm.mjs` (port 8123), then Settings → Connection → **Custom (OpenAI-compatible)** →
> URL `http://127.0.0.1:8123/v1` → Browse → `mock/everquill-roleplay`.

### Using your phone or tablet on the same Wi-Fi

`server.mjs` listens on `0.0.0.0` and prints `Network: http://<pc-ip>:8080/` — open that address in the
phone's browser. In Chrome use **Add to Home screen** to install it as an app (manifest + service worker are
included, so it opens full-screen and its shell works offline).

---

## Hosting on Android with Termux

`everquill-termux.zip` in this folder contains a prebuilt `dist/`, `server.mjs` and `termux-install.sh`.

1. Copy the zip to the phone (USB, `scp`, cloud drive…).
2. In Termux: `pkg install -y unzip && unzip everquill-termux.zip -d everquill && cd everquill`
3. `bash termux-install.sh` (installs Node.js if needed, takes a wake-lock, serves on port 8080).
4. Open `http://127.0.0.1:8080/` in Chrome → menu → **Add to Home screen**.

Notes:

- The app is fully static; `server.mjs` has **zero dependencies** (`node:http` + `node:zlib` only), works with
  Node 18+ and needs no build step on the phone.
- Requests go **directly from the phone's browser to OpenRouter** — the Termux process only serves files, so
  it can even be stopped while the installed PWA is open; start it again to reopen the app.
- If you prefer not to run a server at all, any static host works (GitHub Pages, Netlify, a `nginx` folder):
  upload the contents of `dist/`.
- To refresh a stale Termux copy, re-zip on the PC after `npm run build` and unzip over the old folder.

---

## What's inside

### Character cards — SillyTavern compatible

| Input | Support |
| --- | --- |
| PNG cards (`tEXt` chunk `chara`, plus `ccv3`, `zTXt`/`iTXt` variants) | ✅ |
| V2 (`chara_card_v2`) and V3 (`chara_card_v3`) JSON cards | ✅ |
| Legacy V1 cards (TavernAI `name / description / first_mes …` and `char_name / char_persona …`) | ✅ |
| JSON arrays of cards, exported Everquill JSON | ✅ |
| Fields | name, description, personality, scenario, first_mes, alternate_greetings, mes_example, system_prompt, post_history_instructions, creator_notes, tags, creator, character_version, talkativeness, fav, depth_prompt |
| Character book (lorebook) | keyword / constant / selective entries, secondary keys, case sensitivity, insertion order, before/after-card positions, depth + role entries, scan depth, token budget, recursive scanning |
| Export | SillyTavern V2 JSON, and a PNG card with the card re-embedded in the `chara` chunk (works back in SillyTavern) |

Import by **button**, **drag & drop anywhere on the page**, or the **Load starter pack** button. The starter
pack contains two original characters written for this app: **Mirelle Voss** (gothic mystery in a drowned
library, with alternate openings and a depth-injected "tell") and **The Chronicler** (a Game Master with a full
campaign lorebook and dice-check formatting). Your own cards are never uploaded anywhere — the cards you import
stay in your library (browser plus your own `./data` folder).

The character sheet lets you edit every field, manage alternate greetings, edit lorebook entries, set the
card-level system prompt / post-history / depth prompt, export, and delete. Changes are saved per card.

The sheet has five tabs: **Profile**, **Greetings · N** (first message + every alternate opening + the AI
greeting writer), **Dialogue** (example dialogue), **Lorebook**, **Advanced**. The footer wraps on phones so
JSON / PNG / Save never get clipped. Saving a card whose openings changed also rebuilds the greeting message of
every existing chat of that character (`syncChatGreetings`): new openings show up as swipes/chips immediately, the
opening the chat was showing is kept (tracked by its text if it moved), and a chat started before the card had a
first message gets one prepended. In a chat that hasn't started yet (no messages besides the greeting) the chat
**jumps to the opening you just wrote or edited** (`updateCard(id, patch, { focusGreetingTexts })` →
`syncChatGreetings(chat, char, { focusTexts })`), so a new first message or a freshly generated greeting shows up
immediately without deleting the chat. Embedded pictures in messages/greetings — markdown `![alt](…)` or raw `<img>`
with http(s) or `data:image/*` sources inside the card text — render in chat at bubble width (max-width 100%,
rounded) and open in the lightbox when tapped.

#### Write a greeting with AI
Character sheet → **Greetings** → **Write a greeting with AI** drafts an opening for you:
- Pick the slot in *Write it into*: **New alternate greeting** (default), **First message**, or *replace* an existing
  alternate greeting (`Greeting 2…`).
- Type your idea — what should happen, who/where/mood, anything specific ("first meeting on a rainy night, she
  doesn't trust me yet"). Leave it empty and the model invents an opening that fits the card.
- **Connection** and **Model (optional)** choose which connection profile and model write the greeting — any of
  yours (a cheap profile for drafts, your main one for the best prose; *Same as chat* follows the chat connection,
  blank model = the connection's own model). The choice is stored as the `greeting` task route
  (`settings.taskRoutes.greeting`) and synced with your settings.
- **Generate greeting** sends one non-streaming request (temperature 0.95) to that connection/model with the
  **entire character card** in the system prompt: name, tags, description, personality, scenario, character system
  prompt, post-history instructions, example dialogue, author notes — plus the **original openings** as style
  references (macros resolved). The slot being rewritten is left out of the examples so the new one doesn't copy
  it. Openings written by the AI writer are remembered on the card (`Character.aiOpenings`, internal — not
  exported) and **skipped as examples**, so the model keeps learning from the card author's own prose; only when
  nothing original is left does it fall back to them as a loose guide. The player's wish is attached verbatim and
  the model is told to output only the greeting text (no preamble / code fences; the parser strips fences if it
  slips anyway).
- **Established canon**: the card author's first message (when it exists, wasn't AI-written and isn't the slot being
  rewritten) goes into the prompt as `ESTABLISHED CANON` — the facts of the story's starting point (what happened,
  dates/times, where, who was there, how they met, names, relationships, objects). The model is told the new opening
  must stay consistent with it; if your idea puts it later ("three weeks after", "the next morning"), the canon
  events have already happened and time has passed — it carries the correct facts and consequences forward instead
  of contradicting or resetting them (`canonOpening`, `originalOpenings` in `src/lib/greeting.ts`).
- **Reasoning follows your global settings** (Settings → Generation: Reasoning effort + Thinking budget) — some
  models write much better openings after thinking. OpenRouter connections receive your reasoning setting; custom
  endpoints never do. The token allowance grows with it (`greetingMaxTokens(settings, maxWords)`: base
  `max(2400, words×2+600)` + effort allowance 800 (minimal) / 1400 (low) / 2400 (medium) / 3600 (high), or your
  thinking budget when set, cap 16000) so thinking tokens can't cut the greeting short. With effort *Off* or
  *Auto* nothing extra is added.
- The text lands in the field as an unsaved edit; tweak it and press **Save changes** (or *Create character*).
  Writes go to `src/lib/greeting.ts` (`buildGreetingPrompt`, `generateGreeting`, `otherOpenings`).

### Chat controls

- Streaming replies with a typing indicator, stop button, and per-message stats (model, seconds, lore hits).
- **Swipe like SillyTavern**: `‹ 2 / 3 ›` under every character message; swiping right past the newest swipe
  (even on a single `1 / 1` reply) asks the model for a fresh one — only the character's **replies** ever
  regenerate. The first message is the **greeting**: it holds every alternate opening as swipes, swiping past the
  last opening loops back to the first (it never regenerates), and its ↻ button is labelled **New opening** so
  you can ask the model for an extra opening on demand — a bookmark button then **saves the openings back to the
  character's card** (`first_mes` + `alternate_greetings`), so every future chat starts with them. Fresh chats
  also show quick chips ("Opening 1…") under the greeting.
- **Continue** extends the last reply exactly where it stopped; **Impersonate** (the wand in the composer)
  drafts your next line into the input box for you to edit.
- **Hide the sidebar** (tablet / desktop): the header button collapses the characters column for a wide reading
  area; the choice is saved in the theme settings. With the sidebar hidden the header shows **Show sidebar** (and
  the welcome screen a floating button) to bring it back. On phones the sidebar is the usual slide-in drawer.
- **Scroll that behaves**: while a reply streams the chat follows the end — until you scroll up, at which point
  it lets go immediately and shows a *jump to bottom* button; scroll back down (or press it) and it follows
  again. Sending a message always jumps to the newest text.
- **Avatars on both sides**, always visible (phone and desktop): the character's card art on the left and
  `{{user}}`'s own profile picture on the right (upload it in Settings → Persona; stored only in this browser).
  Tap a **picture in the chat** (message avatars, or the empty-chat hero) to open the **enlarged picture
  viewer** — close it with the ✕, a tap outside, or Esc. The header (avatar + name), the sidebar list and the
  welcome cards keep opening the character profile as before; inside a profile sheet or Persona settings,
  clicking the picture enlarges it with the viewer on top (Esc / ✕ closes just the picture, not the sheet).
- **Tinted dialogue**: quoted speech is coloured with the theme accent (curly quotes, straight quotes and
  guillemets), so dialogue stands out from narration at a glance. Tinting works across inline markdown —
  `"Asking Mommy for **me** for Christmas."` is tinted as one quote even though `<strong>` splits it into three
  text nodes: `decorateDialogue` carries the open-quote state between text nodes (pure scanner in
  `lib/dialogue.ts`: `scanQuoteRuns`), resets it at block boundaries / line breaks, and never tints `code`,
  links or controls.
- **Edit** any message inline, **copy**, **delete** with an inline confirm.
- Multiple saved chats per character: new chat, switch, rename, delete, clear-all, all stored in IndexedDB.
- Token estimate / context budget in the composer footer, lore hits and trimming warnings included.

### Roleplay presets, rules and prompt stuff

Four built-in **presets** (editable, duplicable, restorable):

| Preset | Flavour |
| --- | --- |
| **Immersive Roleplay** | Literary, character-driven default: voice, no-godmoding, continuity, examples, lorebook. |
| **Unfiltered (18+)** | Mature-story modules, no-disclaimer rules and a post-history instruction enabled. |
| **Game Master (dice & rules)** | Second-person GM narration, checks with maths shown in `[Stat check: 12 + 3 = 15 vs DC 13 — success]`, consequences, decision points. |
| **Minimal (card only)** | One-line instruction, close to vanilla SillyTavern. |

**Dialogue-forward by default (enforced):** the built-in *Dialogue-forward (about half spoken)* rule block
(enabled on *Immersive Roleplay* and *Unfiltered (18+)*) now reads **strict**: *at least half of every reply —
by word count — must be {{char}} speaking out loud in double quotes, in several separate spoken lines; narration
may only frame them; a reply made mostly of action and scenery is not acceptable.* Those two system prompts carry
the same voice-balance line. On top of that, **every preset (custom ones included)** gets a generated rule from
**Generation → Dialogue share** (default 50%): a strict voice-balance paragraph in the system prompt *and* a final
`[Voice check]` system message at depth 0 (the last thing the model reads: "count {{char}}'s spoken lines — at
least two separate lines in double quotes, dialogue about N% of the reply; if it's only action, add the words
now"). Raise the share to 65–80% for talkative scenes, or set it to Off. Impersonate and story recaps never get
these rules. When built-in presets change (`rev` bump), saved built-ins pick up new blocks *and* newer library
block wording while keeping your enabled/placement choices; custom presets are never touched.

Each preset owns a **system prompt**, **prompt blocks** (toggleable mini-prompts — literary prose, dialogue
balance, distinct character voice, never write for `{{user}}`, continuity & consequences, slow-burn pacing,
mature themes, intensity, no refusals, dice & mechanics — edit, add, remove and reorder your own), an
**author's note**
(content, depth, role, repeat every N turns), a **post-history instruction** (jailbreak slot at depth 0),
example-dialogue and lorebook toggles, plus sampling defaults. Editing built-ins is saved instantly;
**New preset** starts a clean one from scratch, **Duplicate** copies the current one, and "Restore default
presets" in **Data** brings the built-ins back while keeping your custom presets.

**Prompt & rules editor** (Settings → Prompt & rules) is built for a phone screen: the preset picker is a
grouped dropdown (Built-in / Custom — readable even with dozens of presets), the rest is accordion sections
that open one at a time, and every block is a compact row — enable checkbox, title, role chip, depth chip,
up/down reorder arrows and an expand chevron. Opening a block lets you set:

| Control | What it does |
| --- | --- |
| **Sent as** | `System`, `User` or `AI` (assistant) — the message role the block is transmitted with, like SillyTavern's prompt roles. |
| **In prompt** | System blocks are stacked inside the main system message in list order; User / AI blocks are sent as their own messages right after the system prompt, before the chat history. |
| **In chat + Depth** | Slips the block between messages at N messages from the end (`0` = right after the newest message), with any role. |
| **Title / Prompt text** | Label shown in the list and the text itself (`{{char}}` / `{{user}}` macros work). |
| **↑ ↓ / Remove** | Reorder inside the block list (that's the order blocks are assembled in) or delete the block. |

Presets made before this existed keep working: blocks without a role/placement are treated as System, In prompt.

Prompt assembly follows SillyTavern's layout:

```
system:  preset prompt → card system prompt → lore(before) → description / personality / scenario / persona
         → lore(after) → example dialogue → system blocks (in list order) → length rule → extra
pre:     User / AI blocks marked "In prompt" (their own messages, in list order)
chat:    history … with depth injections spliced in by depth
         ("In chat" blocks, post-history / jailbreak at depth 0, card depth prompt, lore depth entries, author's note)
```

**Length rule (max words)**: every prompt carries an extra instruction — *"Length: keep {{char}}'s reply to at
most N words…"*. Default **600**, minimum **300**; change it with the input or the 300 / 450 / 600 / 900 / 1200
chips in Settings → Generation. It is a prompt rule, not a hard cut-off, so pair it with *Max reply tokens*
(≈ 1 word ≈ 1.4 tokens) if you also want a hard ceiling.

Macros `{{user}}`, `{{char}}`, `{{random:a,b}}`, `{{pick:a::b}}`, `{{roll:2d6+1}}`, `{{newline}}`, `{{trim}}`,
`{{time}}`, `{{date}}`, `{{weekday}}` are substituted at send time (and for display). Dice rolls inside a
message are seeded per message, so the same roll shows on every reload.

Context budget is enforced by dropping the oldest chat turns first, then hard-truncating if a single message
is enormous; the composer shows `~prompt tokens / budget`.

### Connection

- **As many connections as you want** — each one is a named endpoint: provider type (OpenRouter / Custom
  OpenAI-compatible), base URL, API key, model. Several OpenRouter keys (main + cheap), a local Ollama/LM Studio
  server, a proxy on your LAN — they all share the same cards, chats, presets and settings. Pick the one used
  for chat from the **Connection used for chat** list; **New connection / Duplicate / Delete** manage the list;
  every field (name, type, key, advanced base URL, model) edits the selected connection.
- **Editing is separate from “used for chat”** — the list picks which connection you are editing; the one marked
  `●` is used for chat & roleplay (badge in the editor, or a **Use for chat & roleplay** button when editing
  another one). **New connection / Duplicate** never change your roleplay model on their own.
- **Per-extension routing** — extensions that call a model (Story recap) pick their own connection and model
  inside their own settings (Settings → Extensions → Story recap → Settings → *Model for recaps*): *Same as
  chat* or any connection from the list, plus an optional model override. Only that connection's key/base URL is
  used for the extension's requests; chat keeps the active connection. The Connection tab has no task routing.
- **Per connection** — key show/hide, model browser with search (context size, in/out pricing, free-form model
  ids), **Test connection** (OpenRouter key label / usage / limit, or model-list count for custom servers),
  optional custom base URL for OpenRouter proxies; custom servers get base-URL preset chips for Ollama,
  LM Studio, llama.cpp and the local mock. Works with `stream: true` SSE or plain JSON.
- **Upgrading from the old single-endpoint settings** — a saved `provider / openrouterKey / model /
  customBaseUrl …` block (in localStorage or in an old backup file) is converted automatically into a single
  connection on load/restore.
- **Reasoning effort** (Settings → Generation): Auto / Off / Minimal / Low / Medium / High, sent as OpenRouter's
  unified `reasoning: { effort }` parameter (Off → `effort: "none"`, Auto omits the field). Works with thinking
  models across providers; custom (non-OpenRouter) connections never receive the field.
- **Thinking budget** (Settings → Generation, right under Reasoning effort): a token cap for thinking models,
  sent as `reasoning: { max_tokens: N }`. `0` = Default (send nothing, let the model decide); chips for
  1024 / 2048 / 4096 / 8192 or type any value. OpenRouter accepts **only one** of `effort` or `max_tokens` per
  request (sending both fails with a 400), so a budget above 0 **replaces** the effort level — the request carries
  `{ "max_tokens": N }` alone, and Generation shows a notice while both are set. Effort `Off` always wins
  (`{ "effort": "none" }`, no budget), and custom connections never receive `reasoning`. Keep the budget well
  below Max reply tokens — on most models thinking and the reply share that budget. Background jobs (story
  recaps, RPG stats / tracker updates, greeting writer) follow the same Reasoning effort / Thinking budget
  instead of forcing `none` — some models are required to think before answering — and each adds the matching
  headroom on top of its own reply allowance (`reasoningHeadroom` in `lib/llm.ts`).
- Reasoning models: `reasoning` / `reasoning_content` deltas are collected and shown in a collapsible
  "Show reasoning" block.
- Errors are surfaced verbatim (401 key, 402 credits, 429 rate limit, provider messages, CORS hints) and name the
  connection they came from.

### Settings

- **Generation**: reasoning effort, **thinking budget** (tokens — sent as OpenRouter `reasoning.max_tokens`; 0 =
  model default; ignored when effort is Off, and never sent to custom connections), max words per reply,
  **dialogue share** (percent of each reply that should be {{char}} speaking in quotes — 50% default, chips
  0 / 35 / 50 / 65 / 80, injected as the strict voice-balance rule + the closing `[Voice check]` message),
  temperature, top-p, presence/frequency penalties, max reply tokens, context budget, streaming, Enter-to-send,
  auto-scroll. Every number field can be emptied and retyped: tapping it selects the current value, typing
  replaces it, and the clamped number is saved on blur/Enter (so 5000 is one tap + type, no arrow-tapping).
- **Extensions**: optional add-ons — every one is a switch, **off by default** (see below).
- **Persona**: profile picture (upload / change / remove), your name (`{{user}}`) and description, injected
  with every prompt.
- **Appearance**: 12 accent colours + custom colour picker, text size, ambient glow, bubble style
  (glass / flat / bordered), reading column width, avatars, timestamps, reasoning visibility.
- **Data**: cards/chats/messages/storage stats, full JSON backup (cards + chats + settings, including keys)
  and restore, restore default presets, clear chats, erase everything.

### Extensions

Settings → **Extensions** is the home for optional functionality that changes how the app works. Each add-on
is its own card with a switch, starts **off**, keeps its settings folded behind a **Settings** row, and turning
it off never deletes chats, cards or presets. Disabled extensions show no settings at all. Today there are two:

**Formatting fix** (Formatter) — a local, deterministic tidy-up that runs on each finished reply (never on your
messages, never on old chats, never inside code). Models slip on markdown: an unclosed `**bold**`, a stray `*`,
or a missing closing `"quote"` makes the rest of the message bold, italic or dialogue-tinted. With the switch on,
each paragraph of the reply is repaired:

- **Bold** — an odd number of `**` is closed at the end of its paragraph, or — when the marker trails the
  paragraph — removed (with the stray space). `***bold italic***` is handled as a pair + a star.
- **Italics** — the same for single `*`; `* item` bullet lines are left alone.
- **Quotes** — an unmatched `"` is closed at the end of the paragraph (or dropped when it trails it), curly `“ ”`
  are balanced the same way, `""` collapses to one quote. When a paragraph ends inside both a quote and bold,
  it closes as `…."**` so the tint and bold nest correctly.

Each repair can be switched off individually (Bold / Italics / Quotes) under the card's Settings; the closed
card shows a one-line summary (`Fixes bold · italics · quotes`). Clean prose is left untouched — the fixer
reports zero changes and writes nothing different. Unit-tested in `tests/formatfix.test.ts`.

**Story recap** (Summarize) — condenses older messages into short factual recaps. Recaps accumulate as a
**numbered list** (`chat.recaps`): every summarisation writes the next recap (#1, #2, #3 …) for its own block of
messages instead of rewriting one growing text. While the extension is on, the whole numbered list is sent to the
model **in place of** the covered messages (format `1. (4 messages) …`, `2. (4 messages) …`), so long chats stay
inside the context window and cost fewer tokens per reply. The chat log itself is never changed; switching the
extension off just sends the full history again. The transcript sent for a recap includes **both sides** —
{{user}} and {{char}} lines — and the default prompt tells the model to summarise both equally.

- **Auto update** — once more than *Summarize after* messages (default 20) are not covered yet, the recap is
  rewritten before that reply (one extra request; the reply then waits a moment longer).
- **Keep newest** (default 8) — the newest messages are always sent word for word, never summarized.
- **Recap length** — target size in words (default 220); the summarizer prompt is editable under
  *Summarizer prompt (advanced)*.
- **Summarize now / Recap new messages (→ #N)** — writes the next recap for the older messages beyond *Keep
  newest*; the card shows the live state for the open chat and lets you read every recap as a numbered list
  (`1 · 2 msg`, `2 · 2 msg`, …). Earlier recaps are passed to the model as context only — it writes just the new
  recap, never rewrites the old ones.
- **Stale / rebuild** — editing, swiping or deleting a covered message (or a covered anchor) marks the affected
  recap and every later one **outdated**; the button becomes **Rebuild recaps** and rebuilds the whole list from
  the oldest message, so edits make it back in. The composer chip turns amber while the list is outdated.
- The numbered recap list is injected as a system message right before the oldest kept message; while recaps are
  active the composer shows a small **recap 2** chip (number of recaps; tap it to open Extensions). The token
  meter already counts the recaps instead of the dropped messages.
- **Old single-recap chats migrate** — an older `summary` saved in a chat becomes recap #1 on load
  (`normalizeChatRecaps` in `store/library.ts`).
- **Its own model** — recaps follow the *Story recap* route configured inside this extension (*Model for recaps*:
  connection + optional model override), so the summarizer can run on a cheap model (or a whole separate
  connection) while chat stays on the strong one.
- **Collapsible settings** — once enabled, the card keeps a compact **Settings / Show** row with a one-line
  summary (`Cheap local · mock/gamemaster · after 20 · keep 8 · 220w`); tapping it unfolds the route, options,
  this-chat panel and prompt. Disabled extensions show no settings at all, so a long list of extensions stays a
  tidy list of cards.
- **Recap prompt records mature fiction factually** — the default summarizer prompt tells the model the
  transcript is private fiction that may contain mature themes, strong language or violence, and that it must
  record them factually without refusing, lecturing, softening or censoring (the summarised messages leave the
  context, so anything the recap drops is lost). Older default prompts saved in settings are swapped for this
  one on load; a hand-edited prompt is kept (*Reset prompt to default* brings the default back).
- **Recaps think only a little** — the summary request follows the global reasoning switch, but clamped:
  Off stays Off; any effort (Auto/Low/Medium/High) is sent as `effort: "minimal"`; a thinking budget is capped at
  1024 tokens (`recapReasoning` / `RECAP_REASONING` in `lib/summarize.ts`). That keeps models that *must* think
  working without spending thousands of tokens on a 200-word recap. The token allowance is
  `max(1800, words×3+800) + reasoningHeadroom(recap)` (minimal → +800). If a recap model still returns only
  thinking, the error names the model and says to raise the token allowance or pick another *Model for recaps*.
- **Empty replies are explained** — if a thinking model spends the whole *Max reply tokens* budget on reasoning
  and sends no text, the message shows a clear error (raise Max reply tokens / lower Reasoning effort)
  instead of an empty bubble; Generation warns when medium/high effort meets a small token budget.
- One extra non-streaming request (temperature 0.3, routed connection's key/base URL, reasoning per your global
  setting) writes each recap; it reuses the normal chat-completions call, so it works with OpenRouter and any
  custom endpoint.
- **Covered messages are visibly hidden from context** — once a recap list covers a message, the bubble gets an
  *In recap* badge (book icon, tooltip “Covered by the story recap — this message is no longer sent to the model”)
  and is slightly dimmed; the prompt drops it (recaps replace it, `recapCoveredIds` in `lib/summarize.ts`). Where
  the covered block ends, the **recap list sits in the thread as one more message bubble**: a book-icon avatar on
  the left aligned like the other bubbles, a single-line header “Story recap · 2 recaps · 4 messages hidden” with
  *Show/Hide* on the right, and the recaps inside a muted dashed bubble — **collapsed to one preview line by
  default**, expanding to the numbered list (`1 · 2 msg`, `2 · 2 msg`, …). Turning the extension off (or a stale
  list) removes the bubble and all badges — plain history again.

### RPG stats and Chat tracker extensions

Two per-chat state extensions, both **off by default**, both with their own field layout and their own connection
profile (`taskRoutes.rpg` / `taskRoutes.tracker`):

- **RPG stats** — relationship meters and character state: Love, Lust, Trust, Affection (0–100 bars), Mood,
  Relationship (text). Anything editable: add/remove fields, pick an icon (32 lucide icons), a colour (12-swatch
  palette), a kind (*meter*, *number* with optional unit, *text*, *yes/no*), min/max and a default value.
- **Chat tracker** — world facts: Time, Date, Weather, Location, Pregnancy (text) and Money (number, `$` unit).

How they work:

- **Per-chat values** live on the chat record (`chat.rpg` / `chat.tracker`, field id → value); a chat without a
  value falls back to the field default. Every chat has its own numbers.
- **Prompt injection** — while enabled, each extension adds a depth-0 system block right before the
  `[Voice check]` / tail instruction: `[Tracker — current facts of this story's world] …` and
  `[RPG stats — how {{char}} feels toward {{user}} …] …`, telling the model to keep the story consistent and
  never mention the meters.
- **Pinned stats strip** (above the thread, always visible while scrolling, responsive phone/tablet/PC): one card
  per enabled extension with a compact chips row — meters as tiny bars + value (`❤ 80`), facts as `label value`
  chips (`Time late evening`, `Money $320`, horizontally scrollable on phones). The chevron expands the full
  panel in place: RPG meters with coloured glowing bars + `value/max` in a 2-column grid and the tracker as a
  2/3-column tile grid. Each card has **Update now** (⟳), **Edit** (✎), the expand chevron, and a header line
  with auto/manual + last update time. The strip lives outside the message scroller, so it never scrolls away.
- **Editing by hand** — the ✎ button opens a modal: meters get a slider + number field, numbers a number field,
  text a text box, yes/no a toggle; Reset puts the chat back to the field defaults.
- **Updating with the model** — after every finished reply (when *Auto-update after every reply* is on) or on
  **Update now**, the extension sends the last visible messages + current values + its prompt to its own
  connection/model with a JSON-only instruction (`{"values": {"<field id>": <value>}}`); the answer is parsed
  tolerantly (code fences, bare object), unknown ids are ignored, values coerced and clamped to the field bounds,
  and only changed fields are applied (`lib/stats.ts`: `statsBlock`, `buildStatsUpdateMessages`, `parseStatsUpdate`,
  `statsTranscript`). Reasoning follows Settings → Generation; `max_tokens = 1100 + reasoningHeadroom`.
- **Meters move both ways** — the default RPG prompt spells out what raises a meter (kindness, honesty, intimacy,
  flirting, protection, promises kept) and what lowers it (rejection, lies, cruelty, jealousy, fear, disrespect,
  broken trust, insults), with step sizes: small talk 0–3, a meaningful beat 4–10, a big confession / betrayal /
  breakthrough 10–25. Tracker money goes down when `{{user}}` spends and up only when they receive. Values are
  absolute new numbers; if a model answers a negative number for a zero-based field (e.g. `-8`) it is applied as
  a relative decrease and clamped at the minimum. Older default updater prompts saved in settings are replaced by
  the current defaults on load; hand-edited prompts are kept.
- **Settings** (Settings → Extensions → RPG stats / Chat tracker): enable switch, connection + optional model
  override, auto-update switch, fields editor (name, icon, colour, kind, default, min/max, unit), *Add field* /
  *Default fields*, and an *Updater prompt — Advanced* textarea with *Reset prompt to default*. The fields editor
  is phone-first: preview + name + delete on one row, **Icon** / **Type** selects side by side, colour swatches
  that wrap, and **Default / Min / Max** in a 3-column grid (no horizontal overflow down to 320px).

### Spark — dating-app game mode

Everquill's second game mode. Open the sidebar and tap **Spark — dating mode**; it takes over the screen as its own
phone-shaped app (close it with the ✕ to go back to roleplay at any point). Nothing about your normal chats or
cards changes.

- **The deck.** Every character card becomes a dating profile: photo (its avatar, or a gradient with its initial),
  name, age, a one-line headline, bio, interests, "looking for" and a distance chip. Age/tagline/bio/interests are
  derived from the card text the first time (age from "27 years old"/"age: 27" if present, otherwise a stable
  guess), and you can edit any field — or force the app skin — from the card's **i** button → *Edit*; edits are
  stored on the card as `dating` and only used by Spark. The edit sheet also has **Write profile with AI**: add an
  optional hint ("make her funnier, mention the dragon") and the active chat connection drafts age, headline, bio,
  interests and "looking for" straight from the card into the form for you to tweak before saving. Your own bio in
  Spark → Profile has the same **Write my bio with AI** helper (built from your persona description). Swipe the card
  (drag it) or tap ✕ pass / ⭐ super-like /
  ♥ like. Like → match celebration ("It's a match!" / "The glass warms" / "Link established").
- **AI profile at first match.** When you match someone for the first time, the AI reads the **whole card** — description,
  personality, scenario, tags, opening message, example dialogue, author instructions and lorebook notes — and writes a
  proper dating profile (a longer, richer 2–5 sentence bio is fine) saved on the card. Facts that shouldn't be public
  are kept in a private **Hidden facts** field: they never appear on the profile, but the chat prompt gets them so the
  character has real depth and lets things slip out slowly as trust grows. You can read/edit them in the card's ⓘ →
  Edit; if you already saved your own profile it is never overwritten, and if the model is unavailable the derived
  basics are used.
- **Typos don't matter.** The chat prompt tells the character to ignore your spelling, grammar and autocorrect fails —
  never correct or joke about them, just answer what you clearly meant (the hidden status tracker judges intent the
  same way).
- **Multiverse skins.** One mechanic, three flavours picked per card: **Spark** (modern phone app),
  **Looking Glass** (medieval/fantasy — a magic mirror, distances in days' ride and "years apart"), **NovaLink**
  (far-future — "jumps away"). The header, match screen, bubble gradient and copy follow the top card's skin.
- **Pure texting.** Chats are messages, not roleplay: the model is told never to narrate or use `*actions*`, no
  prose, no speaking for you — only what the character would type, 1–4 short bubbles at a time. Replies come back
  as strict JSON (`{"messages":[{text},{photo},{voice}]}`); plain-text replies are still accepted and cleaned up.
  Bubbles arrive one by one behind a typing indicator, with timestamps, day separators and a Delivered → Seen
  receipt under your last message.
- **Imagined media.** Emojis (pick from the Smile row), *photos* and *voice notes* are HTML only — no files or
  synthesis. A photo bubble is a CSS "snapshot" (gradient + emoji motif picked from the description) with the **full
  description of what the picture shows** printed under it next to the caption; tap the picture to open a big
  full-screen viewer with the complete text. A voice note is a playable waveform with a duration and an `Aa`
  transcript toggle. The character sends these on its own too; you can send them from the Image / Mic buttons above
  the composer.
- **Burst variety.** Message count is randomised every turn — sometimes exactly one short text, sometimes just an
  emoji (`😏`), sometimes two quick bubbles, sometimes a rapid-fire burst of 4–6, sometimes one long paragraph
  (300–650 characters). The style is picked in code (`pickSparkBurst`, never the same shape twice in a row) and
  written into the prompt as `BURST STYLE: …` so the model stops settling into "always 3 messages".
- **Hidden match status.** After every delivered reply a small side request (its own connection/model in the
  settings) updates what the character privately thinks of you: **interest** and **trust** (0–100, clamped moves per
  turn: interest −10..+8, trust −8..+6), **mood**, a derived **stage** (Just matched → Chatting → Flirting →
  Crushing hard → Smitten / Cooling off), **red flags** (things you did that bothered them, cumulative) and a one-line
  **secret note** ("what they secretly think"). The next reply gets this as a `[Hidden status …]` block with rules
  for how it must colour their texts (cool at low interest, flirty at 56–80, smitten at 81+, guarded at low trust…)
  — the numbers never appear in the chat. Defaults: tracking **on**, hidden. Spark → Profile → Hidden status tracking
  can switch tracking off, turn on **Reveal hidden status in chat** (adds a pulse button in the chat header opening
  the status sheet: bars, moods, red flags, secret notes, stage, manual Refresh) and edit the tracker prompt.
- **They text first, and they follow up.** A fresh match's opener is generated when you open the chat. If you
  leave them on read, `useSpark.proactiveTick()` (every 15 s while Spark is open, plus once ~2.5 s after opening)
  asks matches whose last message is still unanswered and older than **Wait before a follow-up** (default 75 s) to
  send their own follow-up — up to **Max unanswered follow-ups** (default 2), reset when you reply. Canned
  fallbacks keep a chat alive if the model fails. Tune both in Spark → Profile (and switch double-texting off).
- **Models & connections.** Spark → Profile → *Models & connections* has a connection-profile + optional model
  picker for each job: **Spark chat** (openers, replies, follow-ups), **AI profile writer**, and **hidden status
  tracker** (`taskRoutes.spark|sparkProfile|sparkStatus`; blank = same as your chat connection).
- **Tablet layout.** At tablet widths the Spark frame widens to ~940 px: Discover shows the card on the left and the
  full profile (full bio, every interest, looking-for, distance) on the right; an open chat becomes a two-pane
  messenger with the matches list + brand column (and the tab bar) beside the conversation. Phones keep the
  single-column app with the back button.
- **Closing Spark.** The ✕ (or Esc) fully closes Spark — it stops any running reply/status work, closes sheets and
  the open chat, and resets to the Discover tab, so the next open starts clean and you're right back in normal
  Everquill. Esc closes a profile sheet first, then Spark itself.
- **Your profile.** Spark → Profile edits your own age, city, bio and interests (`settings.spark`, synced with
  settings); name and picture come from Settings → Persona. Chat list shows unread badges, "typing…" and previews
  like `📷 caption`, `🎤 Voice note · 0:07`; unmatch from the chat header (the profile returns to the deck).
- **Storage.** A match is a normal `Chat` with `mode: 'spark'` and `spark: {matchedAt, seenAt, follows}`; messages
  use the existing `ChatMessage` plus `sparkMedia` for photo/voice. They live in `data/chats.json` and sync to
  other devices like any chat, but are hidden from the roleplay chat list/engine (sidebar, Chats sheet,
  `openCharacter`). Swipe decisions live in `settings.spark.swiped`. Tests: `tests/spark.test.ts`.

---

### Privacy & persistence

**Server storage (default when served by `server.mjs` / `start.bat` / Termux):** the library lives in the
project's **`data/`** folder on the machine running Everquill — `data/settings.json` (settings incl. API keys,
presets, extensions), `data/cards.json` (characters) and `data/chats.json` (all chats, swipes, recaps) — plain
JSON, written atomically, just like SillyTavern's data folder. Every device that opens the same address sees the
same characters, chats and settings:

- First connect: if the server has no data yet, this browser's existing library + settings are uploaded (your
  phone's current cards/chats/settings move to the server on the first load — nothing to re-import).
- After that the browser keeps IndexedDB/localStorage as a cache: edits are pushed ~0.7 s after they happen,
  and changes from other devices are pulled on focus and every ~6 s (`/api/meta` → only changed collections are
  fetched). Last write wins per collection; **Data → Send this device's data to the server** overwrites the
  server copy on purpose, **Sync now** pulls immediately.
- Endpoints (same-origin, LAN-only like SillyTavern): `GET /api/health`, `GET /api/meta`,
  `GET /api/data[/settings|cards|chats]`, `PUT /api/data/settings|cards|chats`; data dir overridable with
  `EVERQUILL_DATA`. No server API is needed for chat requests — those still go straight from the browser to your
  provider.
- **Security notes (server):** the API is unauthenticated by default, so anyone who can reach the address on
  your network can read/write the library — including the API keys in `data/settings.json`. For a shared or
  untrusted network set **`EVERQUILL_TOKEN=<password>`** before starting the server: then `/api/*` needs an
  `eq_token` cookie (set once per device by opening `http://<host>:<port>/?token=<password>`) or the header
  `x-everquill-token: <password>`. The server also rejects requests whose `Host` header is not an IP literal,
  localhost, a single-label LAN name or a `*.local/.lan/.home/.internal/.ts.net` name (DNS-rebinding guard;
  allow extra names such as a tunnel domain with `EVERQUILL_ALLOWED_HOSTS=a.example.com,b.example.com` or `*`).
  Every response carries a strict CSP, `X-Frame-Options: DENY`, `nosniff`, `no-referrer` and a Permissions-Policy;
  chat markup is sanitised with DOMPurify before rendering. The static server refuses path traversal outside `dist/`.
  Treat backup exports as secrets (they contain keys too).
- Static hosting (no `server.mjs`, e.g. GitHub Pages, `vite preview`): `/api/health` is absent, so everything
  silently falls back to this browser only — IndexedDB (`everquill`) for cards and chats, localStorage
  (`everquill.settings.v1`) for settings. Settings → Data shows which mode is active ("Project data/ folder" vs
  "This browser only").
- **Erase everything** also empties the server's `data/` files, so the wipe sticks after reload.

Nothing is sent anywhere except the chat-completions request to the endpoint you configure (and the JSON saves
to your own server). No analytics, no accounts, no third-party backend. Backups (Settings → Data → Export) still
work in both modes and hold everything including keys — store them privately.

---

## Project layout

```
src/
  lib/png.ts        PNG chunk reader/writer (tEXt / zTXt / iTXt, CRC32, card embedding)
  lib/card.ts       V1/V2/V3 ↔ internal Character, export to V2 JSON / PNG
  lib/macros.ts     {{user}} {{char}} {{random}} {{pick}} {{roll}} …
  lib/worldinfo.ts  lorebook scan (keys, selective, recursive, depth entries)
  lib/prompt.ts     prompt assembly, depth injections, token budget
  lib/presets.ts    built-in presets, module library, default settings
  lib/llm.ts        OpenRouter / custom endpoint client, SSE streaming, model list, test
  lib/db.ts         IndexedDB helpers
  lib/chat.ts       chat / swipe / history helpers
  lib/files.ts      import, starter pack, PNG export, backup, profile picture helper
  lib/summarize.ts  Story recap extension: transcript, recap request, recap/prompt split
  lib/formatfix.ts  Formatting-fix extension: balances stray **bold**, *italic* and "quote" markers
  lib/greeting.ts   AI greeting writer: card-wide prompt + other openings as examples, idea → greeting text,
                    taskRoutes.greeting routing, reasoning-aware token allowance (greetingMaxTokens)
  lib/markdown.ts   marked + DOMPurify rendering, seeded macros, dialogue tint
  lib/sync.ts       server storage sync (/api): live push, polling pull, first-connect migration,
                    parseRemoteData normalises the nested {settings, cards, chats} aggregate
  store/            zustand stores: settings (persisted, incl. extensions), library (cards, chats, generation, recaps), ui
  components/       Sidebar, ChatHeader, ChatView, MessageItem, Composer, Welcome, Lightbox,
                    ConnectionTab (connections + task routing),
                    CharacterSheet, ChatsSheet, SettingsSheet, PromptEditor, ExtensionsTab, ui primitives
tests/              vitest suites (cards, macros, prompt/worldinfo, chat, backup, llm, summarize, settings, empty-reply, presets, formatfix, greeting, sync, stats, dialogue) — 330 tests
tools/              build-samples.mjs, mock-llm.mjs, peek.mjs, pack-termux.py
docs/screenshots/   README screenshots (demo data only)
.github/workflows/  CI: typecheck, tests, build, server smoke test
server.mjs          zero-dependency server: static dist (gzip/brotli, SPA fallback) + /api data store in ./data
data/               created by server.mjs: settings.json, cards.json, chats.json (shared by all devices)
public/             icon, manifest, service worker, samples/ (starter pack)
termux-install.sh   Termux bootstrap
```

## Development & tests

```bash
npm run dev            # Vite dev server on http://127.0.0.1:5183
npm test               # vitest (node) — 330 tests
npm run samples        # rebuild the two original starter cards + samples/index.json
npm run build          # tsc --noEmit + vite build → dist/
node tools/mock-llm.mjs  # OpenAI-compatible streaming mock on :8123 (logs to tools/mock-requests.jsonl)
```

CI (`.github/workflows/ci.yml`) runs on every push and pull request: `npm ci`, `tsc --noEmit`, the full vitest
suite, a production build, and a smoke test that boots `server.mjs` and checks `/api/health` and `/`.

The test suite is plain Node (no browser needed): card parsing (fixtures are generated in-test, so no
third-party cards are bundled), macros, prompt assembly and depth injection, lorebook scanning, chat/swipe
helpers, the LLM client wire format (SSE streaming, reasoning XOR thinking-budget, error paths), backup /
restore, server-sync payload parsing, the stats/tracker update parser, the dialogue-tint scanner, the
formatting fix, the AI greeting writer, and the recap list (numbering, covered ids, stale handling, prompt
migration).

## Troubleshooting

- **"Failed to fetch" / CORS**: the custom endpoint must allow the page's origin. OpenRouter and the bundled
  mock do. For Ollama set `OLLAMA_ORIGINS=*`; for LM Studio enable CORS in server settings.
- **401 / 402 from OpenRouter**: wrong key, or credits exhausted (402). Test connection shows key usage.
- **PNG says "no SillyTavern character data"**: the image is plain artwork; import the card PNG that carries
  the `chara` chunk (or its `.json`).
- **A card imports with an empty description**: some sites ship non-standard PNG metadata (e.g. `aicc_card`);
  use their JSON export instead.
- **Phone can't open the PC URL (`192.168.x.x:8080`)**:
  1. Is the server actually running? `netstat -ano | findstr :8080` should show `0.0.0.0:8080 LISTENING`.
     Start it **detached** with a double-click on `start-hidden.vbs` (no console window) — a `start.bat` window
     works too and stays open while you leave it running. A shortcut named *Everquill Server* is placed in your
     Startup folder so it comes back after a reboot/logoff.
  2. Windows Firewall: when Windows classifies the Wi-Fi as **Public**, a cancelled firewall prompt for
     `node.exe` leaves *inbound Block* rules (named `node.exe`) that override the Node.js allow rules — the PC
     itself can reach the page, phones can't. Run **`allow-lan.bat`** once (click **Yes** on the UAC prompt):
     it deletes those block rules and adds an allow rule for TCP 8080 on every profile. Result is written to
     `tools\allow-lan.log`.
  3. Both devices must be on the same Wi-Fi; `HOST=127.0.0.1 node server.mjs` restricts to local only.
- **Reset everything**: Settings → Data → Erase everything (clears IndexedDB + localStorage keys, the server's
  `data/` files, and reloads).
- **Data looks wrong on a second device**: Settings → Data shows *Project data/ folder* vs *This browser only*
  plus last-sync time. **Sync now** pulls from the server; **Send this device's data to the server** overwrites
  the server copy with this device's library (last write wins per collection: settings / cards / chats).

## Credits

Built with [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com),
[Zustand](https://zustand.docs.pmnd.rs), [marked](https://marked.js.org), [DOMPurify](https://github.com/cure53/DOMPurify)
and [Lucide](https://lucide.dev) icons. Card format compatibility follows the SillyTavern / Character Card V2/V3
specifications; Everquill is an independent project and is not affiliated with SillyTavern.

## License

MIT © Everquill contributors — see [`LICENSE`](LICENSE).
