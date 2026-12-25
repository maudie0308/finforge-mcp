import { Actor } from 'apify';
import type { Action } from './schemas.js';

export const events = {
  convert_fx_rates: 'fx-converted',
  fetch_worldbank_macro: 'macro-fetched',
  backtest_ohlcv_strategy: 'strategy-backtested',
  model_saas_economics: 'saas-modeled',
  validate_financial_ids: 'financial-ids-validated',
} as const satisfies Record<Action, string>;

export async function chargeSuccess(action: Action, payloadBytes: number): Promise<void> {
  if (!(payloadBytes > 0) || !Actor.isAtHome()) return;
  const eventName = events[action];
  try {
    await Actor.charge({ eventName, count: 1 });
  } catch (error) {
    console.warn(
      'Apify billing unavailable for ' + eventName,
      error instanceof Error ? error.message : 'Charge failed',
    );
  }
}
