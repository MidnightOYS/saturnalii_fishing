// Opt in only live **settings** models. Never enumerate browser storage or pull
// scene data, asset names/URLs, file inputs, selection/search or undo history.
const sections = new Map<string, () => object>();

export function registerSettingsSection(key: string, snapshot: () => object): void {
  if (sections.has(key)) throw new Error('Duplicate settings export section: ' + key);
  sections.set(key, snapshot);
}

export function snapshotSettings(now = new Date()) {
  const settings = Object.fromEntries([...sections].sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([key, snapshot]) => [key, structuredClone(snapshot())]));
  return {
    format: 'gnev-glubin.visual-v2.settings',
    schemaVersion: 1,
    exportedAt: now.toISOString(),
    settings,
  };
}
