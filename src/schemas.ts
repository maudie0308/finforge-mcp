import { z } from 'zod';

export const maxBytes = 5 * 1024 * 1024;

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

export class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamError';
  }
}

export function checkSize(data: unknown): void {
  const serialized = JSON.stringify(data) ?? '';
  if (Buffer.byteLength(serialized) > maxBytes) {
    throw new InputError('Input exceeds 5 MB limit');
  }
}

export function roundTo(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

const currencyCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'Must be a 3-letter ISO 4217 currency code');

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be an ISO date in YYYY-MM-DD format');

const positiveRate = z.number().finite().gt(0).max(1e9);

const singleRatesMap = z.record(currencyCode, positiveRate);
const historicalRatesMap = z.record(isoDate, singleRatesMap);

const macroSeriesPoint = z.object({
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2,3}$/, 'Must be an ISO-2 or ISO-3 country code'),
  countryName: z.string().trim().min(1).max(120).optional(),
  year: z.number().int().min(1960).max(2100),
  value: z.number().finite().nullable(),
});

const ohlcvRow = z.object({
  date: z.string().trim().min(4).max(40),
  open: z.number().finite().gt(0),
  high: z.number().finite().gt(0),
  low: z.number().finite().gt(0),
  close: z.number().finite().gt(0),
  volume: z.number().finite().min(0).optional(),
});

const backtestParams = z.object({
  fastPeriod: z.number().int().min(2).max(100).default(10),
  slowPeriod: z.number().int().min(3).max(250).default(30),
  bollingerPeriod: z.number().int().min(5).max(100).default(20),
  bollingerStdDev: z.number().finite().min(0.5).max(4).default(2),
  donchianEntryPeriod: z.number().int().min(3).max(100).default(20),
  donchianExitPeriod: z.number().int().min(2).max(100).default(10),
  rsiPeriod: z.number().int().min(2).max(50).default(14),
  rsiLongThreshold: z.number().finite().min(50).max(85).default(55),
  rsiExitThreshold: z.number().finite().min(15).max(50).default(45),
});

const invoiceLineItem = z.object({
  description: z.string().trim().min(1).max(200).optional(),
  quantity: z.number().finite().min(0).max(1e9),
  unitPrice: z.number().finite().min(-1e12).max(1e12),
  discountPct: z.number().finite().min(0).max(100).default(0),
  discountAmount: z.number().finite().min(0).max(1e12).default(0),
  taxRatePct: z.number().finite().min(0).max(100).optional(),
  claimedLineTotal: z.number().finite().min(-1e12).max(1e12).optional(),
});

const invoiceCheck = z.object({
  invoiceId: z.string().trim().min(1).max(80).optional(),
  currency: currencyCode.optional(),
  lineItems: z.array(invoiceLineItem).min(1).max(500),
  invoiceTaxRatePct: z.number().finite().min(0).max(100).optional(),
  shippingAmount: z.number().finite().min(-1e12).max(1e12).default(0),
  invoiceDiscountAmount: z.number().finite().min(0).max(1e12).default(0),
  claimedSubtotal: z.number().finite().min(-1e12).max(1e12).optional(),
  claimedTax: z.number().finite().min(-1e12).max(1e12).optional(),
  claimedTotal: z.number().finite().min(-1e12).max(1e12),
  tolerance: z.number().finite().min(0).max(100).default(0.02),
});

export const schemas = {
  convert_fx_rates: z.object({
    amount: z.number().finite().min(0).max(1e15).default(1000),
    base: currencyCode.default('USD'),
    symbols: z.array(currencyCode).min(1).max(40).optional(),
    date: isoDate.optional(),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    spreadBps: z.number().finite().min(0).max(5000).default(0),
    customRates: z.union([singleRatesMap, historicalRatesMap]).optional(),
  }),

  fetch_worldbank_macro: z.object({
    indicator: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Za-z0-9._-]+$/, 'Must be an indicator preset or World Bank code')
      .default('GDP_GROWTH'),
    countries: z
      .array(
        z
          .string()
          .trim()
          .regex(/^[A-Za-z]{2,3}$/, 'Must be an ISO-2 or ISO-3 country code'),
      )
      .min(1)
      .max(20)
      .default(['USA']),
    startYear: z.number().int().min(1960).max(2100).default(2019),
    endYear: z.number().int().min(1960).max(2100).default(2024),
    mockSeries: z.array(macroSeriesPoint).min(1).max(5000).optional(),
  }),

  backtest_ohlcv_strategy: z.object({
    data: z.union([z.string().trim().min(10).max(maxBytes), z.array(ohlcvRow).min(20).max(50000)]),
    strategy: z
      .enum([
        'sma_cross',
        'ema_trend',
        'bollinger_reversion',
        'donchian_breakout',
        'rsi_momentum',
        'compare_all',
      ])
      .default('sma_cross'),
    params: backtestParams.optional(),
    initialCapital: z.number().finite().min(100).max(1e12).default(10000),
    commissionBps: z.number().finite().min(0).max(500).default(10),
    slippageBps: z.number().finite().min(0).max(500).default(5),
    inSampleRatio: z.number().finite().min(0.4).max(0.9).default(0.7),
    annualizationFactor: z.number().finite().min(1).max(365).default(252),
    riskFreeRatePct: z.number().finite().min(0).max(20).default(0),
    includeTrades: z.boolean().default(true),
    maxTradesReturned: z.number().int().min(1).max(500).default(100),
  }),

  model_saas_economics: z.object({
    startingMrr: z.number().finite().min(0).max(1e12).default(2000),
    monthlyNewCustomers: z.number().finite().min(0).max(1e8).default(25),
    arpu: z.number().finite().gt(0).max(1e9).default(49),
    monthlyChurnPct: z.number().finite().min(0).max(100).default(4),
    grossMarginPct: z.number().finite().gt(0).max(100).default(85),
    cac: z.number().finite().min(0).max(1e9).default(180),
    monthlyFixedCosts: z.number().finite().min(0).max(1e12).default(6000),
    startingCash: z.number().finite().min(0).max(1e12).default(50000),
    months: z.number().int().min(1).max(60).default(24),
    monthlyNewCustomerGrowthPct: z.number().finite().min(-50).max(100).default(0),
    expansionMrrPct: z.number().finite().min(0).max(50).default(0),
  }),

  validate_financial_ids: z.object({
    ibans: z.array(z.string().trim().min(1).max(64)).max(200).optional(),
    cards: z.array(z.string().trim().min(1).max(64)).max(200).optional(),
    euVats: z.array(z.string().trim().min(1).max(64)).max(200).optional(),
    leis: z.array(z.string().trim().min(1).max(64)).max(200).optional(),
    invoices: z.array(invoiceCheck).max(100).optional(),
  }),
};

export type Action = keyof typeof schemas;
export type Args<K extends Action> = z.infer<(typeof schemas)[K]>;
export const actions = Object.keys(schemas) as Action[];

export const descriptions: Record<Action, string> = {
  convert_fx_rates:
    'Convert amounts and fetch ECB/Frankfurter single-date or historical range FX rates with basis-point spread calculations (supports offline customRates).',
  fetch_worldbank_macro:
    'Query official World Bank v2 macroeconomic indicators (GDP, inflation, unemployment, population, exports, or custom codes) with YoY growth statistics (supports offline mockSeries).',
  backtest_ohlcv_strategy:
    'Run a pure TypeScript anti-lookahead T+1 next-open OHLCV strategy backtest (SMA, EMA, Bollinger, Donchian, RSI, or compare_all) with IS/OOS overfit audit and quant metrics (research/educational analytics only).',
  model_saas_economics:
    'Calculate SaaS unit economics (LTV, LTV/CAC, CAC payback, break-even, runway, ARR at M12/M24), 3x3 sensitivity matrix, and monthly cohort cash-flow projections.',
  validate_financial_ids:
    'Batch-validate IBAN (ISO 13616 mod-97), PCI-safe masked card BIN/Luhn checks, EU VAT formats with country lookup, LEI (ISO 17442 mod-97), and invoice arithmetic reconciliation.',
};
