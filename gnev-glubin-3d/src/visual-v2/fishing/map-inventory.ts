import type { BaitKind, FishingInventory } from './inventory-state';
import './map-inventory.css';

const isBait = (kind: string): kind is BaitKind => ['bait-worm', 'bait-fly', 'bait-lure'].includes(kind);

export function mountMapInventory(button: HTMLButtonElement, inventory: FishingInventory, onOpen: () => void) {
  const dialog = document.createElement('dialog');
  dialog.id = 'map-inventory';
  dialog.setAttribute('aria-labelledby', 'map-inventory-title');
  dialog.innerHTML = `
    <header><h2 id="map-inventory-title">Корзина</h2><button type="button" autofocus aria-label="Закрыть корзину">×</button></header>
    <p class="map-inventory__equipment"></p>
    <div class="map-inventory__grid" aria-hidden="true"></div>
    <ul class="map-inventory__items" aria-label="Содержимое корзины"></ul>`;
  document.body.append(dialog);
  button.setAttribute('aria-controls', dialog.id);
  const equipment = dialog.querySelector('p')!;
  const grid = dialog.querySelector<HTMLElement>('.map-inventory__grid')!;
  const items = dialog.querySelector('ul')!;
  const close = dialog.querySelector('button')!;

  function render() {
    const state = inventory.getState();
    const size = state.basket === 'leather' ? 6 : 5;
    grid.style.setProperty('--inventory-size', String(size));
    const cells = Array.from({ length: size * size }, () => document.createElement('span'));
    const rows: HTMLLIElement[] = [];
    equipment.textContent = `${state.coins} др. · ${state.instrument === 'golden-harp' ? 'Золотая арфа' : 'Деревянная арфа'}${state.ownsCloak ? ' · Плащ Аргоса' : ''}`;
    for (const { kind, x, y, turns, count } of state.items) {
      const name = inventory.itemName(kind);
      if (!name) continue;
      const bait = isBait(kind);
      for (const [dx, dy] of inventory.itemShape(kind, turns)) {
        const cell = cells[(y + dy) * size + x + dx];
        if (!cell) continue;
        cell.dataset.kind = bait ? 'bait' : 'catch';
        cell.title = name;
        if (dx === 0 && dy === 0) cell.textContent = bait ? String(count) : name[0];
      }
      const row = document.createElement('li');
      rows.push(row);
      const label = document.createElement('span');
      label.textContent = `${name}${bait ? ` × ${count}` : ''}`;
      row.append(label);
      if (bait) {
        const equip = document.createElement('button');
        const equipped = kind === state.activeBait;
        equip.type = 'button';
        equip.disabled = equipped;
        equip.textContent = equipped ? 'Выбрана' : 'Оснастить';
        equip.setAttribute('aria-label', equipped ? `Выбранная наживка: ${name}` : `Оснастить: ${name}`);
        equip.addEventListener('click', () => {
          if (!inventory.equipBait(kind)) return;
          render();
          const next = items.querySelector<HTMLButtonElement>('button:not(:disabled)');
          (next ?? close).focus({ preventScroll: true });
        });
        row.append(equip);
      }
    }
    if (!rows.length) {
      const empty = document.createElement('li');
      empty.textContent = 'Корзина пуста.';
      rows.push(empty);
    }
    grid.replaceChildren(...cells);
    items.replaceChildren(...rows);
  }

  button.addEventListener('click', () => {
    if (dialog.open) return;
    onOpen();
    render();
    dialog.showModal();
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => button.focus({ preventScroll: true }));
  window.addEventListener('storage', () => { if (dialog.open) render(); });
  return { get open() { return dialog.open; } };
}
