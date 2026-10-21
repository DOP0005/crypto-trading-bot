import type { Signal, Strategy } from '../types';

/** Referencia: compra en la primera oportunidad y no vende nunca. Toda estrategia debe superarla. */
export class BuyAndHold implements Strategy {
  readonly name = 'buy-and-hold';
  readonly params = {};
  readonly lookback = 1;

  decide(): Signal {
    return 'buy';
  }
}
