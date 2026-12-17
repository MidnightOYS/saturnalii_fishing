// Only an announced event can select a separate voyage. A normal URL must keep
// the exact legacy key, including when a messenger appends tracking parameters.
export function voyageStorageKey(base: string, search = location.search) {
  return new URLSearchParams(search).get('event') === 'basket-1' ? base + '.event.basket-1' : base;
}
