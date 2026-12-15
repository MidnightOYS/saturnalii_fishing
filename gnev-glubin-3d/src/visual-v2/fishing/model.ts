export type FishingLane = 0 | 1 | 2;

export interface FishingNote {
  /** Beat offset from the beginning of the phrase, before pre-roll. */
  beat: number;
  lane: FishingLane;
}

export interface FishingChart {
  id: string;
  title: string;
  section: string;
  difficulty: 1 | 2 | 3;
  /** Fish rewarded by this authored track, when it has a catch assignment. */
  fish: string;
  /** Fish kind from the Ithaca catch catalogue; absent for practice-only tracks. */
  catchFish?: string;
  bpm: number;
  beats: number;
  pulses: number;
  pickupBeats: number;
  pitches: [number, number, number];
  events: FishingNote[];
}

export interface FishingBalance {
  castSeconds: number;
  castSwingFraction: number;
  castSplashFraction: number;
  waitMinSeconds: number;
  waitMaxSeconds: number;
  hookWindowSeconds: number;
  preRollSeconds: number;
  noteLeadEasySeconds: number;
  noteLeadMediumSeconds: number;
  noteLeadHardSeconds: number;
  earlyWindowSeconds: number;
  lateWindowSeconds: number;
  assistWindowSeconds: number;
  perfectWindowSeconds: number;
  inputGraceSeconds: number;
  passingRate: number;
  heartsEnabled: boolean;
  clayMissLimit: number;
  harpMissLimit: number;
  audioSnapSeconds: number;
  hitGain: number;
  mutedGain: number;
  mutedCutoffHz: number;
  mutedQ: number;
  cueGain: number;
  escapeCueGain: number;
  mutedReleaseSeconds: number;
  sideResponse: number;
  sideCenterTarget: number;
  sideEdgeTarget: number;
  rodResponse: number;
  rodLean: number;
  rodReelLean: number;
  surgeDecay: number;
  surgeBase: number;
  surgePeak: number;
  idleSurge: number;
  reelingDecay: number;
  tensionBase: number;
  tensionSurge: number;
  tensionReeling: number;
  distanceResponse: number;
  distanceGain: number;
}

export type FishingBalanceKey = keyof FishingBalance;

export interface FishingSettingDescriptor {
  label: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

const balanceDefaults: FishingBalance = {
  castSeconds: .75,
  castSwingFraction: .52,
  castSplashFraction: .92,
  waitMinSeconds: 2,
  waitMaxSeconds: 4.3,
  hookWindowSeconds: 2.2,
  preRollSeconds: 2.45,
  noteLeadEasySeconds: 2.35,
  noteLeadMediumSeconds: 1.9,
  noteLeadHardSeconds: 1.55,
  earlyWindowSeconds: .100,
  lateWindowSeconds: .140,
  assistWindowSeconds: .050,
  perfectWindowSeconds: .045,
  inputGraceSeconds: .032,
  passingRate: .65,
  heartsEnabled: true,
  clayMissLimit: 3,
  harpMissLimit: 5,
  audioSnapSeconds: .055,
  hitGain: 1.42,
  mutedGain: .96,
  mutedCutoffHz: 1100,
  mutedQ: .65,
  cueGain: .435,
  escapeCueGain: .87,
  mutedReleaseSeconds: .16,
  sideResponse: 3.2,
  sideCenterTarget: -.43,
  sideEdgeTarget: .78,
  rodResponse: 7,
  rodLean: .35,
  rodReelLean: .5,
  surgeDecay: 4.3,
  surgeBase: .16,
  surgePeak: .78,
  idleSurge: .08,
  reelingDecay: 4.8,
  tensionBase: .13,
  tensionSurge: .36,
  tensionReeling: .18,
  distanceResponse: 6,
  distanceGain: .96,
};

export const FISHING_BALANCE_DESCRIPTORS: Record<FishingBalanceKey, FishingSettingDescriptor> = {
  castSeconds: { label: 'Длительность заброса', min: .2, max: 2, step: .05, unit: 'с' },
  castSwingFraction: { label: 'Момент свиста удилища', min: .01, max: 1, step: .01, unit: '%' },
  castSplashFraction: { label: 'Момент всплеска поплавка', min: .65, max: 1, step: .01, unit: '%' },
  waitMinSeconds: { label: 'Пауза до поклёвки · минимум', min: .2, max: 8, step: .1, unit: 'с' },
  waitMaxSeconds: { label: 'Пауза до поклёвки · максимум', min: .2, max: 12, step: .1, unit: 'с' },
  hookWindowSeconds: { label: 'Окно подсечки', min: .3, max: 5, step: .1, unit: 'с' },
  preRollSeconds: { label: 'Вступление ритма', min: .5, max: 5, step: .05, unit: 'с' },
  noteLeadEasySeconds: { label: 'Видимость нот · лёгкий', min: .5, max: 4, step: .05, unit: 'с' },
  noteLeadMediumSeconds: { label: 'Видимость нот · средний', min: .5, max: 4, step: .05, unit: 'с' },
  noteLeadHardSeconds: { label: 'Видимость нот · сложный', min: .5, max: 4, step: .05, unit: 'с' },
  earlyWindowSeconds: { label: 'Окно раннего нажатия', min: .01, max: .3, step: .005, unit: 'с' },
  lateWindowSeconds: { label: 'Окно позднего нажатия', min: .01, max: .4, step: .005, unit: 'с' },
  assistWindowSeconds: { label: 'Допуск подсказки', min: 0, max: .2, step: .005, unit: 'с' },
  perfectWindowSeconds: { label: 'Точное попадание', min: .005, max: .15, step: .005, unit: 'с' },
  inputGraceSeconds: { label: 'Запас доставки ввода', min: 0, max: .1, step: .001, unit: 'с' },
  passingRate: { label: 'Доля верных попаданий', min: .25, max: 1, step: .01, unit: '%' },
  heartsEnabled: { label: 'Ограничивать ошибки сердцами' },
  clayMissLimit: { label: 'Ошибки · глина', min: 1, max: 12, step: 1, unit: 'шт.' },
  harpMissLimit: { label: 'Ошибки · арфа', min: 1, max: 12, step: 1, unit: 'шт.' },
  audioSnapSeconds: { label: 'Подтяжка раннего звука', min: 0, max: .12, step: .005, unit: 'с' },
  hitGain: { label: 'Громкость ноты', min: 0, max: 2, step: .01 },
  mutedGain: { label: 'Громкость ошибочной ноты', min: 0, max: 1, step: .01 },
  mutedCutoffHz: { label: 'Фильтр ошибочной ноты', min: 200, max: 5000, step: 50, unit: 'Гц' },
  mutedQ: { label: 'Резонанс фильтра', min: .1, max: 8, step: .05 },
  cueGain: { label: 'Громкость звуковых сигналов', min: 0, max: 1, step: .005 },
  escapeCueGain: { label: 'Громкость срыва рыбы', min: 0, max: 1, step: .01 },
  mutedReleaseSeconds: { label: 'Затухание ошибочной ноты', min: .03, max: .5, step: .01, unit: 'с' },
  sideResponse: { label: 'Отклик направления рыбы', min: .5, max: 12, step: .1 },
  sideCenterTarget: { label: 'Цель рыбы на средней дорожке', min: -.9, max: 0, step: .01 },
  sideEdgeTarget: { label: 'Цель рыбы на крайних дорожках', min: .1, max: 1, step: .01 },
  rodResponse: { label: 'Отклик удилища', min: .5, max: 16, step: .1 },
  rodLean: { label: 'Наклон удилища', min: 0, max: 1, step: .01 },
  rodReelLean: { label: 'Наклон при подтягивании', min: 0, max: 1, step: .01 },
  surgeDecay: { label: 'Спад рывка рыбы', min: .5, max: 12, step: .1 },
  surgeBase: { label: 'Начальный рывок', min: 0, max: 1, step: .01 },
  surgePeak: { label: 'Сила рывка', min: 0, max: 1, step: .01 },
  idleSurge: { label: 'Рывок в паузе', min: 0, max: .5, step: .01 },
  reelingDecay: { label: 'Спад подтягивания', min: .5, max: 12, step: .1 },
  tensionBase: { label: 'Натяжение лески', min: 0, max: .5, step: .01 },
  tensionSurge: { label: 'Натяжение от рывка', min: 0, max: 1, step: .01 },
  tensionReeling: { label: 'Натяжение от подтягивания', min: 0, max: .8, step: .01 },
  distanceResponse: { label: 'Отклик дистанции рыбы', min: .5, max: 16, step: .1 },
  distanceGain: { label: 'Сближение за попадания', min: 0, max: 1, step: .01 },
};

export function defaultFishingBalance(): FishingBalance {
  return { ...balanceDefaults };
}

export function normalizeFishingBalance(value: unknown): FishingBalance {
  const stored = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const out = { ...balanceDefaults };
  for (const key of Object.keys(balanceDefaults) as FishingBalanceKey[]) {
    const descriptor = FISHING_BALANCE_DESCRIPTORS[key];
    const candidate = stored[key];
    if (typeof out[key] === 'boolean') {
      (out as unknown as Record<string, boolean | number>)[key] = typeof candidate === 'boolean' ? candidate : out[key] as boolean;
    } else if (typeof candidate === 'number' && Number.isFinite(candidate) && descriptor.min !== undefined && descriptor.max !== undefined && descriptor.step !== undefined) {
      const snapped = descriptor.min + Math.round((candidate - descriptor.min) / descriptor.step) * descriptor.step;
      (out as unknown as Record<string, boolean | number>)[key] = Math.min(descriptor.max, Math.max(descriptor.min, Number(snapped.toFixed(5))));
    }
  }
  if (out.waitMaxSeconds < out.waitMinSeconds) out.waitMaxSeconds = out.waitMinSeconds;
  return out;
}
