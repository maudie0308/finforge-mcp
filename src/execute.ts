import { Actor } from 'apify';
import { schemas, type Action, checkSize, InputError } from './schemas.js';
import { convertFxRates, type FetchLike } from './tools/fx.js';
import { fetchWorldbankMacro } from './tools/macro.js';
import { backtestOhlcvStrategy } from './tools/backtest.js';
import { modelSaasEconomics } from './tools/saas.js';
import { validateFinancialIds } from './tools/validate.js';
import { chargeSuccess } from './billing.js';

export interface ExecuteOptions {
  batch?: boolean;
  fetchFn?: FetchLike;
}

export async function execute(
  action: Action,
  input: unknown,
  options: boolean | ExecuteOptions = false,
): Promise<Record<string, unknown>> {
  const opts: ExecuteOptions = typeof options === 'boolean' ? { batch: options } : options;
  const batch = Boolean(opts.batch);
  const fetchFn = opts.fetchFn ?? fetch;

  checkSize(input);
  let data: Record<string, unknown>;

  switch (action) {
    case 'convert_fx_rates': {
      const args = schemas.convert_fx_rates.parse(input);
      data = await convertFxRates(args, fetchFn);
      break;
    }
    case 'fetch_worldbank_macro': {
      const args = schemas.fetch_worldbank_macro.parse(input);
      data = await fetchWorldbankMacro(args, fetchFn);
      break;
    }
    case 'backtest_ohlcv_strategy': {
      const args = schemas.backtest_ohlcv_strategy.parse(input);
      data = backtestOhlcvStrategy(args);
      break;
    }
    case 'model_saas_economics': {
      const args = schemas.model_saas_economics.parse(input);
      data = modelSaasEconomics(args);
      break;
    }
    case 'validate_financial_ids': {
      const args = schemas.validate_financial_ids.parse(input);
      data = validateFinancialIds(args);
      break;
    }
    default:
      throw new InputError('Unknown action');
  }

  const result = { action, ...data };
  const payloadBytes = Buffer.byteLength(JSON.stringify(result));

  if (batch) {
    await Actor.setValue('OUTPUT', result);
    await Actor.pushData(result);
  }

  await chargeSuccess(action, payloadBytes);
  return result;
}
