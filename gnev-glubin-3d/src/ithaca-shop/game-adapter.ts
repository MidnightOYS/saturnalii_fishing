import { rodPrices } from '../artel';
import type { Expedition } from '../expedition';
import { conditionNames, stakeKey } from '../polyphemus/rules';
import { fish } from '../rules/game.js';
import type { IthacaShopState, IthacaShopTrade } from './contract';

export function readIthacaShop(game: Expedition, notice: string): IthacaShopState {
  const { gold, artel } = game.meta;
  const inventory = game.polyphemus.inventory();
  const saleTotal = game.saleValue;
  const marketPrice = game.artelUpgradePrice('market');
  const rodPrice = game.rodPrice;

  return {
    gold,
    catch: inventory.map(item => ({
      id: stakeKey(item),
      species: item.id,
      name: fish[item.id].name + (item.condition ? ` (${conditionNames[item.condition].toLowerCase()})` : ''),
      count: item.count,
      unitPrice: game.salePrice(item),
    })),
    saleTotal,
    volumeBonus: saleTotal - inventory.reduce((sum, item) => sum + item.price * item.count, 0),
    repairDebt: artel.repairDebt,
    market: {
      name: 'Рыбацкий рынок',
      description: `Уровень ${artel.buildings.market} · Открывает следующую удочку`,
      price: marketPrice,
      unavailableReason: marketPrice === null ? 'Максимальный уровень' : gold < marketPrice ? 'Не хватает драхм' : null,
    },
    rod: {
      name: 'Удочка',
      description: `Уровень ${artel.rod + 1} · Улучшение увеличивает дальность заброса`,
      price: rodPrice,
      unavailableReason: artel.rod >= rodPrices.length ? 'Лучшая удочка снаряжена'
        : rodPrice === null ? 'Сначала улучши рынок' : gold < rodPrice ? 'Не хватает драхм' : null,
    },
    notice,
  };
}

export function tradeAtIthacaShop(game: Expedition, trade: IthacaShopTrade): string | null {
  if (game.run || game.polyphemus.round) return null;

  switch (trade.type) {
    case 'upgrade-market':
      return game.upgradeArtel('market') ? 'Рыбацкий рынок улучшен.' : null;
    case 'buy-rod':
      return game.buyRod() ? 'Новая удочка снаряжена.' : null;
    case 'sell-one':
    case 'sell-all': {
      const inventory = game.polyphemus.inventory();
      if (!inventory.length) return null;
      const before = game.meta.gold;
      const debt = game.meta.artel.repairDebt;
      if (trade.type === 'sell-one') {
        const stake = inventory.find(item => stakeKey(item) === trade.id);
        if (!stake) return null;
        game.sellStake(stake);
      } else {
        game.sell();
      }
      const paid = debt - game.meta.artel.repairDebt;
      return `За улов получено ${game.meta.gold - before} др.${paid ? ` В счёт ремонта удержано ${paid} др.` : ''}`;
    }
  }
}
