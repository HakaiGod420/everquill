import { useMemo, useState } from 'react';
import { Check, MessageSquareText, Pencil, Plus, Trash2, X } from 'lucide-react';
import { chatDisplayTitle, chatPreview } from '../lib/chat';
import { cx, formatRelative } from '../lib/util';
import { useLibrary } from '../store/library';
import { useUi } from '../store/ui';
import { Button, Modal } from './ui';

export function ChatsSheet() {
  const open = useUi((s) => s.sheet === 'chats');
  const closeSheet = useUi((s) => s.closeSheet);
  const toast = useUi((s) => s.toast);

  const char = useLibrary((s) => s.cards.find((c) => c.id === s.activeCharId));
  const chats = useLibrary((s) => s.chats);
  const activeChatId = useLibrary((s) => s.activeChatId);
  const selectChat = useLibrary((s) => s.selectChat);
  const newChat = useLibrary((s) => s.newChat);
  const renameChat = useLibrary((s) => s.renameChat);
  const deleteChat = useLibrary((s) => s.deleteChat);
  const clearCharacterChats = useLibrary((s) => s.clearCharacterChats);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const list = useMemo(
    () => chats.filter((c) => c.characterId === char?.id && c.mode !== 'spark').sort((a, b) => b.updatedAt - a.updatedAt),
    [chats, char?.id],
  );

  if (!char) return null;

  const commitRename = (id: string) => {
    renameChat(id, renameText);
    setRenamingId(null);
  };

  return (
    <Modal
      open={open}
      onClose={closeSheet}
      title={`Chats with ${char.name}`}
      subtitle={`${list.length} saved ${list.length === 1 ? 'story' : 'stories'} · stored in this browser`}
      size="md"
      footer={
        <Button
          variant="primary"
          size="md"
          className="w-full"
          onClick={() => {
            newChat(char.id, 0);
            closeSheet();
          }}
        >
          <Plus size={16} /> Start a new chat
        </Button>
      }
    >
      <div className="space-y-2 p-3">
        {list.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-zinc-500">No saved chats yet.</p>
        )}
        {list.map((c) => {
          const active = c.id === activeChatId;
          const msgs = c.messages.filter((m) => !m.hidden).length;
          return (
            <div
              key={c.id}
              className={cx(
                'rounded-2xl border transition',
                active ? 'border-accent-soft bg-accent-softer' : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.05]',
              )}
            >
              {renamingId === c.id ? (
                <div className="flex items-center gap-2 p-3">
                  <input
                    autoFocus
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename(c.id);
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    className="h-9 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3 text-sm text-zinc-100 outline-none focus:border-accent-soft"
                  />
                  <button
                    type="button"
                    aria-label="Save title"
                    onClick={() => commitRename(c.id)}
                    className="grid h-8 w-8 place-items-center rounded-xl bg-accent-soft text-white hover:brightness-110"
                  >
                    <Check size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel rename"
                    onClick={() => setRenamingId(null)}
                    className="grid h-8 w-8 place-items-center rounded-xl text-zinc-400 hover:bg-white/10"
                  >
                    <X size={15} />
                  </button>
                </div>
              ) : (
                <div className="flex items-start gap-2 p-3">
                  <button
                    type="button"
                    onClick={() => {
                      selectChat(c.id);
                      closeSheet();
                    }}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    <span className="bg-accent-soft mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl">
                      <MessageSquareText size={16} className="text-accent" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-zinc-100">{chatDisplayTitle(c, char)}</span>
                        {active && (
                          <span className="bg-accent shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-white uppercase">
                            Open
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-zinc-500">
                        {chatPreview(c)}
                      </span>
                      <span className="mt-1 block text-[10px] text-zinc-600">
                        {msgs} message{msgs === 1 ? '' : 's'} · updated {formatRelative(c.updatedAt)}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      aria-label="Rename chat"
                      title="Rename"
                      onClick={() => {
                        setRenamingId(c.id);
                        setRenameText(c.title === 'New chat' ? '' : c.title);
                        setConfirmDeleteId(null);
                      }}
                      className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
                    >
                      <Pencil size={14} />
                    </button>
                    {confirmDeleteId === c.id ? (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[11px] text-rose-200">
                        <button type="button" onClick={() => deleteChat(c.id)} className="rounded px-1 font-medium hover:bg-rose-500/30">
                          Delete
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className="rounded px-1 hover:bg-white/10">
                          No
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label="Delete chat"
                        title="Delete chat"
                        onClick={() => setConfirmDeleteId(c.id)}
                        className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {list.length > 0 && (
        <div className="px-5 pb-4">
          {confirmClear ? (
            <span className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-rose-500/25 bg-rose-500/[0.07] px-2.5 py-1.5 text-[11px] text-rose-200">
              Delete all {list.length} chats with {char.name}? This cannot be undone.
              <button
                type="button"
                onClick={() => {
                  void clearCharacterChats(char.id);
                  setConfirmClear(false);
                  closeSheet();
                  toast('Chats cleared — a fresh story is ready', 'ok');
                }}
                className="rounded-lg px-2 py-0.5 font-medium hover:bg-rose-500/25"
              >
                Delete all
              </button>
              <button type="button" onClick={() => setConfirmClear(false)} className="rounded-lg px-2 py-0.5 hover:bg-white/10">
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="text-[11px] text-rose-300/70 hover:text-rose-200"
            >
              Clear every chat with {char.name}…
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
