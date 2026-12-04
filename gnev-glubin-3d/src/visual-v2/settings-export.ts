// Each scene module owns its model, validation, and UI. Never enumerate browser
// storage or include asset URLs, placements, file inputs, selection/search or undo history.
type Plain = Record<string, unknown>;
type Section = { snapshot: () => object; apply?: (value: object) => void };
const sections = new Map<string, Section>();
const format = 'gnev-glubin.visual-v2.settings';
function record(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function registerSettingsSection<T extends object>(
  key: string, snapshot: () => T, apply?: (value: T) => void,
): void {
  if (sections.has(key)) throw new Error('Duplicate settings section: ' + key);
  sections.set(key, { snapshot, apply: apply ? value => apply(value as T) : undefined });
}

export function snapshotSettings(now = new Date()) {
  const settings = Object.fromEntries([...sections].sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([key, { snapshot }]) => [key, structuredClone(snapshot())]));
  return { format, schemaVersion: 1, exportedAt: now.toISOString(), settings };
}

export function isSettingsFile(value: unknown): value is ReturnType<typeof snapshotSettings> {
  return record(value) && value.format === format && value.schemaVersion === 1 && record(value.settings);
}

/** Keep only keys and value types owned by the live section. Its adapter still
 * validates bounds / enums. Old JSON intentionally leaves new controls alone. */
function merge(current: unknown, incoming: unknown): unknown {
  if (record(current)) {
    if (!record(incoming)) return structuredClone(current);
    return Object.fromEntries(Object.entries(current).map(([key, value]) => [
      key, merge(value, Object.hasOwn(incoming, key) ? incoming[key] : undefined),
    ]));
  }
  if (Array.isArray(current)) {
    if (!Array.isArray(incoming) || current.length !== incoming.length) return structuredClone(current);
    return current.map((value, i) => merge(value, incoming[i]));
  }
  if (typeof current === 'number') return typeof incoming === 'number' && Number.isFinite(incoming) ? incoming : current;
  if (typeof current === 'boolean' || typeof current === 'string') return typeof current === typeof incoming ? incoming : current;
  return structuredClone(current);
}

export function applySettings(value: unknown): { applied: number; skipped: string[] } {
  if (!isSettingsFile(value)) throw new Error('Неверный формат общих настроек');
  const staged: Array<{ key: string; apply: (value: object) => void; previous: object; next: object }> = [];
  const skipped: string[] = [];
  for (const [key, incoming] of Object.entries(value.settings)) {
    const section = sections.get(key);
    if (!section?.apply || !record(incoming)) { skipped.push(key); continue; }
    const previous = structuredClone(section.snapshot());
    staged.push({ key, apply: section.apply, previous, next: merge(previous, incoming) as object });
  }
  if (!staged.length) throw new Error('Нет подходящих разделов настроек');
  const touched: typeof staged = [];
  try {
    for (const entry of staged) { touched.push(entry); entry.apply(entry.next); }
  } catch (error) {
    for (const entry of touched.reverse()) { try { entry.apply(entry.previous); } catch { /* Other sections can still be restored. */ } }
    throw error;
  }
  return { applied: staged.length, skipped };
}
