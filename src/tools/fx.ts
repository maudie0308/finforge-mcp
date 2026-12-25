import { InputError, UpstreamError, roundTo, type Args } from '../schemas.js';

const FRANKFURTER_BASE_URL = 'https://api.frankfurter.app';
const MAX_RANGE_DAYS = 3660;
const FETCH_TIMEOUT_MS = 10_000;

export type FetchLike = typeof fetch;

interface SingleConversion {
  currency: string;
  rate: number;
  midAmount: number;
  effectiveRate: number;
  effectiveAmount: number;
  spreadBps: number;
  spreadCostBase: number;
  spreadCostQuote: number;
}

interface RangePoint {
  date: string;
  rate: number;
  midAmount: number;
  effectiveRate: number;
  effectiveAmount: number;
}

interface HistoricalCurrencySummary {
  currency: string;
  observations: number;
  startDate: string;
  endDate: string;
  startRate: number;
  endRate: number;
  minRate: number;
  maxRate: number;
  avgRate: number;
  periodChangePct: number;
  series: RangePoint[];
}

function parseStrictIsoDate(dateStr: string, label: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) throw new InputError(`Invalid ${label}: expected YYYY-MM-DD`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new InputError(`Invalid calendar date for ${label}: ${dateStr}`);
  }
  return dt;
}

function normalizeRatesMap(
  raw: Record<string, number>,
  base: string,
): Record<string, number> {
  const upper: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    upper[k.trim().toUpperCase()] = v;
  }
  const baseFactor = upper[base] ?? 1;
  if (!(baseFactor > 0)) {
    throw new InputError(`Invalid custom rate for base currency ${base}`);
  }
  const normalized: Record<string, number> = {};
  for (const [k, v] of Object.entries(upper)) {
    normalized[k] = k === base ? 1 : v / baseFactor;
  }
  return normalized;
}

function isHistoricalCustomRates(
  customRates: NonNullable<Args<'convert_fx_rates'>['customRates']>,
): customRates is Record<string, Record<string, number>> {
  const entries = Object.entries(customRates);
  if (entries.length === 0) {
    throw new InputError('customRates cannot be empty');
  }
  const firstVal = entries[0][1];
  return typeof firstVal === 'object' && firstVal !== null;
}

function buildSingleConversion(
  currency: string,
  rate: number,
  amount: number,
  spreadBps: number,
): SingleConversion {
  const spreadFactor = spreadBps / 10_000;
  const midAmount = amount * rate;
  const effectiveRate = rate * (1 - spreadFactor);
  const effectiveAmount = amount * effectiveRate;
  const spreadCostBase = amount * spreadFactor;
  const spreadCostQuote = midAmount - effectiveAmount;
  return {
    currency,
    rate: roundTo(rate, 6),
    midAmount: roundTo(midAmount, 4),
    effectiveRate: roundTo(effectiveRate, 6),
    effectiveAmount: roundTo(effectiveAmount, 4),
    spreadBps,
    spreadCostBase: roundTo(spreadCostBase, 4),
    spreadCostQuote: roundTo(spreadCostQuote, 4),
  };
}

function buildHistoricalSummaries(
  dateToRates: Record<string, Record<string, number>>,
  targetSymbols: string[],
  amount: number,
  spreadBps: number,
): HistoricalCurrencySummary[] {
  const sortedDates = Object.keys(dateToRates).sort();
  if (sortedDates.length === 0) {
    throw new InputError('No historical FX observations available for the requested range');
  }
  const spreadFactor = spreadBps / 10_000;
  const summaries: HistoricalCurrencySummary[] = [];

  for (const currency of targetSymbols) {
    const series: RangePoint[] = [];
    for (const date of sortedDates) {
      const rate = dateToRates[date]?.[currency];
      if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
        const effectiveRate = rate * (1 - spreadFactor);
        series.push({
          date,
          rate: roundTo(rate, 6),
          midAmount: roundTo(amount * rate, 4),
          effectiveRate: roundTo(effectiveRate, 6),
          effectiveAmount: roundTo(amount * effectiveRate, 4),
        });
      }
    }
    if (series.length === 0) {
      throw new InputError(`No historical rates found for target currency ${currency}`);
    }
    const rates = series.map((p) => p.rate);
    const startRate = rates[0];
    const endRate = rates[rates.length - 1];
    const minRate = Math.min(...rates);
    const maxRate = Math.max(...rates);
    const avgRate = rates.reduce((sum, r) => sum + r, 0) / rates.length;
    const periodChangePct = startRate > 0 ? ((endRate - startRate) / startRate) * 100 : 0;

    summaries.push({
      currency,
      observations: series.length,
      startDate: series[0].date,
      endDate: series[series.length - 1].date,
      startRate: roundTo(startRate, 6),
      endRate: roundTo(endRate, 6),
      minRate: roundTo(minRate, 6),
      maxRate: roundTo(maxRate, 6),
      avgRate: roundTo(avgRate, 6),
      periodChangePct: roundTo(periodChangePct, 4),
      series,
    });
  }
  return summaries;
}

async function fetchJson(url: string, fetchFn: FetchLike): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'finforge-mcp/1.0',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'network error';
    throw new UpstreamError(`Frankfurter FX API request failed: ${detail}`);
  }

  if (response.status === 404 || response.status === 422) {
    let message = `Unsupported FX currency or date (${response.status})`;
    try {
      const errBody = (await response.json()) as { message?: string };
      if (errBody?.message) message = `FX query rejected: ${errBody.message}`;
    } catch {
      // keep default message
    }
    throw new InputError(message);
  }
  if (!response.ok) {
    throw new UpstreamError(`Frankfurter FX API returned HTTP ${response.status}`);
  }
  return response.json();
}

export async function convertFxRates(
  args: Args<'convert_fx_rates'>,
  fetchFn: FetchLike = fetch,
) {
  const base = args.base.toUpperCase();
  const requestedSymbols = args.symbols
    ? [...new Set(args.symbols.map((s) => s.toUpperCase()))]
    : undefined;

  if (args.date && (args.startDate || args.endDate)) {
    throw new InputError('Cannot specify both single date and startDate/endDate range');
  }
  if (args.endDate && !args.startDate) {
    throw new InputError('startDate is required when endDate is provided');
  }
  if (args.date) {
    parseStrictIsoDate(args.date, 'date');
  }
  if (args.startDate) {
    const start = parseStrictIsoDate(args.startDate, 'startDate');
    if (args.endDate) {
      const end = parseStrictIsoDate(args.endDate, 'endDate');
      if (start > end) {
        throw new InputError('startDate must be on or before endDate');
      }
      const diffDays = (end.getTime() - start.getTime()) / 86_400_000;
      if (diffDays > MAX_RANGE_DAYS) {
        throw new InputError(`Historical range cannot exceed ${MAX_RANGE_DAYS} days`);
      }
    }
  }

  const isRangeMode = Boolean(args.startDate);

  // Offline deterministic customRates path
  if (args.customRates) {
    if (isHistoricalCustomRates(args.customRates)) {
      const normalizedByDate: Record<string, Record<string, number>> = {};
      const allSymbols = new Set<string>();
      for (const [dateKey, rateMap] of Object.entries(args.customRates)) {
        parseStrictIsoDate(dateKey, 'customRates date');
        if (args.startDate && dateKey < args.startDate) continue;
        if (args.endDate && dateKey > args.endDate) continue;
        const norm = normalizeRatesMap(rateMap, base);
        normalizedByDate[dateKey] = norm;
        for (const sym of Object.keys(norm)) {
          if (sym !== base) allSymbols.add(sym);
        }
      }
      const targetSymbols = requestedSymbols ?? [...allSymbols].sort();
      if (targetSymbols.length === 0) {
        throw new InputError('No target currencies found in customRates');
      }
      // Ensure base -> base is supported if explicitly requested
      for (const dateKey of Object.keys(normalizedByDate)) {
        normalizedByDate[dateKey][base] = 1;
      }
      const historical = buildHistoricalSummaries(
        normalizedByDate,
        targetSymbols,
        args.amount,
        args.spreadBps,
      );
      const dates = Object.keys(normalizedByDate).sort();
      return {
        source: 'custom_rates' as const,
        mode: 'range' as const,
        base,
        amount: args.amount,
        spreadBps: args.spreadBps,
        startDate: dates[0],
        endDate: dates[dates.length - 1],
        historical,
        summary: {
          currencies: historical.length,
          observationsPerCurrency: historical[0]?.observations ?? 0,
        },
      };
    }

    if (isRangeMode) {
      throw new InputError(
        'Historical range mode with customRates requires date-keyed rates (e.g., { "2025-01-02": { "EUR": 0.92 } })',
      );
    }

    const norm = normalizeRatesMap(args.customRates, base);
    const targetSymbols =
      requestedSymbols ??
      Object.keys(norm)
        .filter((k) => k !== base)
        .sort();
    if (targetSymbols.length === 0) {
      throw new InputError('No target currencies found in customRates');
    }
    const conversions: SingleConversion[] = [];
    for (const sym of targetSymbols) {
      const rate = sym === base ? 1 : norm[sym];
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
        throw new InputError(`Missing custom rate for requested currency ${sym}`);
      }
      conversions.push(buildSingleConversion(sym, rate, args.amount, args.spreadBps));
    }
    return {
      source: 'custom_rates' as const,
      mode: 'single' as const,
      base,
      amount: args.amount,
      spreadBps: args.spreadBps,
      date: args.date ?? 'custom',
      conversions,
      summary: {
        currencies: conversions.length,
        spreadBps: args.spreadBps,
      },
    };
  }

  // Live Frankfurter / ECB official API path
  const remoteSymbols = requestedSymbols?.filter((s) => s !== base);
  const onlyBaseRequested =
    requestedSymbols !== undefined && requestedSymbols.length === 1 && requestedSymbols[0] === base;

  if (onlyBaseRequested && !isRangeMode) {
    const conversions = [buildSingleConversion(base, 1, args.amount, args.spreadBps)];
    return {
      source: 'frankfurter_ecb' as const,
      mode: 'single' as const,
      base,
      amount: args.amount,
      spreadBps: args.spreadBps,
      date: args.date ?? 'latest',
      conversions,
      summary: {
        currencies: 1,
        spreadBps: args.spreadBps,
      },
    };
  }

  const query = new URLSearchParams({ from: base });
  if (remoteSymbols && remoteSymbols.length > 0) {
    query.set('to', remoteSymbols.join(','));
  }

  if (isRangeMode) {
    const rangeSegment = `${args.startDate}..${args.endDate ?? ''}`;
    const url = `${FRANKFURTER_BASE_URL}/${rangeSegment}?${query.toString()}`;
    const payload = (await fetchJson(url, fetchFn)) as {
      start_date?: string;
      end_date?: string;
      rates?: Record<string, Record<string, number>>;
    };
    if (!payload?.rates || typeof payload.rates !== 'object') {
      throw new UpstreamError('Frankfurter FX API returned unexpected range payload');
    }
    const dateToRates: Record<string, Record<string, number>> = {};
    const discovered = new Set<string>();
    for (const [d, map] of Object.entries(payload.rates)) {
      const upperMap: Record<string, number> = { [base]: 1 };
      for (const [k, v] of Object.entries(map)) {
        const sym = k.toUpperCase();
        upperMap[sym] = v;
        discovered.add(sym);
      }
      dateToRates[d] = upperMap;
    }
    const targetSymbols = requestedSymbols ?? [...discovered].sort();
    const historical = buildHistoricalSummaries(
      dateToRates,
      targetSymbols,
      args.amount,
      args.spreadBps,
    );
    return {
      source: 'frankfurter_ecb' as const,
      mode: 'range' as const,
      base,
      amount: args.amount,
      spreadBps: args.spreadBps,
      startDate: payload.start_date ?? args.startDate!,
      endDate: payload.end_date ?? args.endDate ?? historical[0]?.endDate ?? args.startDate!,
      historical,
      summary: {
        currencies: historical.length,
        observationsPerCurrency: historical[0]?.observations ?? 0,
      },
    };
  }

  const pathSegment = args.date ?? 'latest';
  const url = `${FRANKFURTER_BASE_URL}/${pathSegment}?${query.toString()}`;
  const payload = (await fetchJson(url, fetchFn)) as {
    date?: string;
    rates?: Record<string, number>;
  };
  if (!payload?.rates || typeof payload.rates !== 'object') {
    throw new UpstreamError('Frankfurter FX API returned unexpected payload');
  }
  const upperRates: Record<string, number> = { [base]: 1 };
  for (const [k, v] of Object.entries(payload.rates)) {
    upperRates[k.toUpperCase()] = v;
  }
  const targetSymbols =
    requestedSymbols ??
    Object.keys(payload.rates)
      .map((k) => k.toUpperCase())
      .sort();

  const conversions: SingleConversion[] = [];
  for (const sym of targetSymbols) {
    const rate = upperRates[sym];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
      throw new InputError(`Rate unavailable from ECB for currency ${sym}`);
    }
    conversions.push(buildSingleConversion(sym, rate, args.amount, args.spreadBps));
  }

  return {
    source: 'frankfurter_ecb' as const,
    mode: 'single' as const,
    base,
    amount: args.amount,
    spreadBps: args.spreadBps,
    date: payload.date ?? args.date ?? 'latest',
    conversions,
    summary: {
      currencies: conversions.length,
      spreadBps: args.spreadBps,
    },
  };
}
