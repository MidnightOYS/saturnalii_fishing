import type { IthacaShopAction, IthacaShopOffer, IthacaShopState } from './contract';
import './shop.css';

const fishDragType = 'application/x-gd-ithaca-fish';

const escape = (value: string | number): string => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]!);

function offer(offer: IthacaShopOffer, action: 'upgrade-market' | 'buy-rod', label: string): string {
  const reason = offer.unavailableReason;
  return `<article class="ithaca-offer">
    <div><h3>${escape(offer.name)}</h3><p>${escape(offer.description)}</p>${reason ? `<small>${escape(reason)}</small>` : ''}</div>
    <button type="button" data-shop-action="${action}" ${reason || offer.price === null ? 'disabled' : ''}>
      ${escape(label)}${offer.price !== null ? ` · ${escape(offer.price)} др.` : ''}
    </button>
  </article>`;
}

/** Render the location without attaching persistent listeners to the host. */
export function renderIthacaShop(host: HTMLElement, state: IthacaShopState, dispatch: (action: IthacaShopAction) => void): void {
  const previous = host.querySelector<HTMLElement>('.ithaca-shop');
  const active = document.activeElement instanceof HTMLElement && previous?.contains(document.activeElement)
    ? document.activeElement : null;
  const focusAction = active?.dataset.shopAction;
  const focusFish = active?.dataset.fishId;
  const root = document.createElement('section');
  root.className = 'ithaca-shop';
  root.innerHTML = `<div class="ithaca-scene" aria-hidden="true"><div class="ithaca-odysseus"></div><div class="ithaca-merchant"></div></div>
    <div class="ithaca-shop-content">
      <header class="ithaca-shop-head">
        <div><span class="ithaca-kicker">Итака · у причала</span><h2 id="menu-title" tabindex="-1">Лавка торговца</h2></div>
        <div class="ithaca-wallet"><span>Кошелёк</span><strong data-shop-balance>${escape(state.gold)} <i class="ithaca-coin" role="img" aria-label="драхм"></i></strong></div>
      </header>
      <div class="ithaca-shop-columns">
        <section class="ithaca-cargo" aria-labelledby="ithaca-cargo-title">
          <div class="ithaca-panel-head"><div><h3 id="ithaca-cargo-title">Улов в корзине</h3></div><span class="ithaca-cargo-count">${state.catch.reduce((n, fish) => n + fish.count, 0)} шт.</span></div>
          <div class="ithaca-catch-list" data-shop-catch>
            ${state.catch.length ? state.catch.map(fish => `<div class="ithaca-fish" draggable="true" data-fish-id="${escape(fish.id)}" data-species="${escape(fish.species)}">
              <i class="ithaca-fish-art" aria-hidden="true"></i>
              <div><strong>${escape(fish.name)}</strong><small>${escape(fish.count)} шт. · ${escape(fish.unitPrice)} др. за рыбу</small></div>
              <button type="button" data-shop-action="sell-one" data-fish-id="${escape(fish.id)}" aria-label="Продать одну: ${escape(fish.name)}">Продать</button>
            </div>`).join('') : '<p class="ithaca-empty">Корзина пуста. Вернись с уловом, и торговец назначит цену.</p>'}
          </div>
          <div class="ithaca-sale-total"><span>За весь улов</span><strong data-shop-total>${escape(state.saleTotal)} др.</strong></div>
          <button type="button" class="ithaca-primary" data-shop-action="sell-all" ${state.catch.length ? '' : 'disabled'}>Продать весь улов</button>
        </section>
        <section class="ithaca-market" aria-labelledby="ithaca-market-title">
          <div class="ithaca-panel-head"><div><h3 id="ithaca-market-title">На прилавке</h3></div></div>
          ${offer(state.market, 'upgrade-market', 'Улучшить')}
          ${offer(state.rod, 'buy-rod', 'Купить')}
          <div class="ithaca-ledger"><div><span>Бонус за объём</span><strong>+${escape(state.volumeBonus)} др.</strong></div><div><span>Долг за ремонт</span><strong>${escape(state.repairDebt)} др.</strong></div></div>
        </section>
      </div>
      <footer class="ithaca-shop-foot"><div class="ithaca-amphora" aria-label="Амфора для продажи рыбы"><span>Перетащи рыбу к торговцу</span></div><p class="ithaca-notice" role="status" aria-live="polite"></p><button type="button" data-shop-action="close">Покинуть лавку</button></footer>
    </div>`;
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-shop-action]');
    if (!button || button.disabled || !root.contains(button)) return;
    switch (button.dataset.shopAction) {
      case 'sell-one': if (button.dataset.fishId) dispatch({ type: 'sell-one', id: button.dataset.fishId }); break;
      case 'sell-all': dispatch({ type: 'sell-all' }); break;
      case 'upgrade-market': dispatch({ type: 'upgrade-market' }); break;
      case 'buy-rod': dispatch({ type: 'buy-rod' }); break;
      case 'close': dispatch({ type: 'close' }); break;
    }
  });
  root.addEventListener('dragstart', event => {
    const fish = (event.target as Element).closest<HTMLElement>('.ithaca-fish');
    if (fish?.dataset.fishId && event.dataTransfer) {
      event.dataTransfer.setData(fishDragType, fish.dataset.fishId);
      event.dataTransfer.effectAllowed = 'move';
    }
  });
  const amphora = root.querySelector<HTMLElement>('.ithaca-amphora')!;
  amphora.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes(fishDragType)) return;
    event.preventDefault(); amphora.classList.add('is-over');
  });
  amphora.addEventListener('dragleave', () => amphora.classList.remove('is-over'));
  amphora.addEventListener('drop', event => {
    event.preventDefault(); amphora.classList.remove('is-over');
    const id = event.dataTransfer?.getData(fishDragType);
    if (id && state.catch.some(fish => fish.id === id)) dispatch({ type: 'sell-one', id });
  });
  const status = previous?.querySelector<HTMLElement>('.ithaca-notice');
  if (status) root.querySelector('.ithaca-notice')!.replaceWith(status);
  host.replaceChildren(root);
  const liveStatus = root.querySelector<HTMLElement>('.ithaca-notice')!;
  if (liveStatus.textContent !== state.notice) liveStatus.textContent = state.notice;
  if (active) {
    const candidates = Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-shop-action]:not(:disabled)'));
    const next = candidates.find(button => button.dataset.shopAction === focusAction && (!focusFish || button.dataset.fishId === focusFish))
      ?? (focusAction === 'sell-one' ? candidates.find(button => button.dataset.shopAction === 'sell-one') : undefined)
      ?? candidates[0]
      ?? root.querySelector<HTMLElement>('#menu-title');
    next?.focus();
  }
}
