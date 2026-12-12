export type IthacaShopFish = {
  id: string;
  species: string;
  name: string;
  count: number;
  unitPrice: number;
};

export type IthacaShopOffer = {
  name: string;
  description: string;
  price: number | null;
  unavailableReason: string | null;
};

export type IthacaShopState = {
  gold: number;
  catch: readonly IthacaShopFish[];
  saleTotal: number;
  volumeBonus: number;
  repairDebt: number;
  market: IthacaShopOffer;
  rod: IthacaShopOffer;
  notice: string;
};

export type IthacaShopTrade =
  | { type: 'sell-one'; id: string }
  | { type: 'sell-all' }
  | { type: 'upgrade-market' }
  | { type: 'buy-rod' };

export type IthacaShopAction = IthacaShopTrade | { type: 'close' };
