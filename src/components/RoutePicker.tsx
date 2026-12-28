import { ChevronDown } from 'lucide-react';
import type { TaskRoute, TaskRoutes } from '../types';
import { activeConnection, resolveTarget } from '../lib/llm';
import { useSettings } from '../store/settings';
import { inputCls, selectCls } from './ui';

/**
 * Connection profile + model picker for a background AI task (preset builder, world generator, …).
 * Blank connection = follow the active chat connection; blank model = the connection's own model.
 */
export function RoutePicker({ task, title }: { task: keyof TaskRoutes; title: string }) {
  const s = useSettings();
  const route: TaskRoute = s.taskRoutes?.[task] ?? { connectionId: null, model: '' };
  const target = resolveTarget(s, route);
  const chatConn = activeConnection(s);
  const set = (patch: Partial<TaskRoute>) => s.updateTaskRoute(task, patch);

  return (
    <div className="space-y-1.5">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block min-w-0">
          <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Connection</span>
          <span className="relative block">
            <select
              aria-label={`${title} connection`}
              className={`${selectCls} pr-8 text-[12.5px]`}
              value={route.connectionId ?? ''}
              onChange={(e) => set({ connectionId: e.target.value || null })}
            >
              <option value="">Same as chat ({chatConn.name})</option>
              {s.connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.id === s.activeConnectionId ? ' · chat' : ''} — {c.model || 'no model'}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400" />
          </span>
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
            Model (optional)
          </span>
          <input
            aria-label={`${title} model`}
            className={`${inputCls} text-[12.5px]`}
            value={route.model ?? ''}
            onChange={(e) => set({ model: e.target.value })}
            placeholder={target.model || 'connection model'}
          />
        </label>
      </div>
      <p className="text-[10.5px] leading-relaxed text-zinc-500">
        Runs on <span className="text-zinc-300">{target.connectionName}</span> · {target.model || 'no model set'}.
        Blank model = the connection&apos;s own model.
      </p>
    </div>
  );
}
