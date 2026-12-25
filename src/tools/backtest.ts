import { parse } from 'csv-parse/sync';
import { InputError, roundTo, type Args } from '../schemas.js';

export interface OhlcvBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type SingleStrategy =
  | 'sma_cross'
  | 'ema_trend'
  | 'bollinger_reversion'
  | 'donchian_breakout'
  | 'rsi_momentum';

export const SINGLE_STRATEGIES: SingleStrategy[] = [
  'sma_cross',
  'ema_trend',
  'bollinger_reversion',
  'donchian_breakout',
  'rsi_momentum',
];

export const BACKTEST_DISCLAIMER =
  'Historical research and educational analytics only. Not financial, investment, or trading advice. Past performance does not guarantee future results.';

export interface TradeRecord {
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  holdingBars: number;
  grossReturnPct: number;
  netReturnPct: number;
  netPnl: number;
  totalCosts: number;
  exitReason: 'signal' | 'end_of_period';
}

export interface WindowMetrics {
  startDate: string;
  endDate: string;
  bars: number;
  initialCapital: number;
  finalEquity: number;
  totalReturnPct: number;
  buyAndHoldReturnPct: number;
  cagrPct: number;
  sharpeRatio: number;
  sortinoRatio: number | null;
  maxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number | null;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  avgTradeReturnPct: number;
  exposurePct: number;
  totalCosts: number;
}

interface StrategyParams {
  fastPeriod: number;
  slowPeriod: number;
  bollingerPeriod: number;
  bollingerStdDev: number;
  donchianEntryPeriod: number;
  donchianExitPeriod: number;
  rsiPeriod: number;
  rsiLongThreshold: number;
  rsiExitThreshold: number;
}

const DEFAULT_PARAMS: StrategyParams = {
  fastPeriod: 10,
  slowPeriod: 30,
  bollingerPeriod: 20,
  bollingerStdDev: 2,
  donchianEntryPeriod: 20,
  donchianExitPeriod: 10,
  rsiPeriod: 14,
  rsiLongThreshold: 55,
  rsiExitThreshold: 45,
};

function parsePositiveNumber(raw: unknown, field: string, rowIdx: number): number {
  const cleaned =
    typeof raw === 'string' ? raw.trim().replace(/[$,%\s,]/g, '') : raw;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) {
    throw new InputError(`Invalid positive ${field} at OHLCV row ${rowIdx + 1}`);
  }
  return num;
}

function parseOptionalVolume(raw: unknown, rowIdx: number): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/[,\s]/g, '') : raw;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    throw new InputError(`Invalid volume at OHLCV row ${rowIdx + 1}`);
  }
  return num;
}

function parseOhlcvData(data: Args<'backtest_ohlcv_strategy'>['data']): {
  bars: OhlcvBar[];
  wasSorted: boolean;
} {
  let bars: OhlcvBar[];

  if (typeof data === 'string') {
    let records: Record<string, string>[];
    try {
      records = parse(data, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        relax_column_count: false,
      }) as Record<string, string>[];
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'invalid CSV';
      throw new InputError(`Failed to parse OHLCV CSV: ${msg}`);
    }
    if (records.length < 20) {
      throw new InputError(`OHLCV dataset requires at least 20 bars, received ${records.length}`);
    }
    if (records.length > 50_000) {
      throw new InputError('OHLCV dataset exceeds 50,000 bar limit');
    }

    const firstKeys = Object.keys(records[0]);
    const findKey = (aliases: string[]) =>
      firstKeys.find((k) => aliases.includes(k.trim().toLowerCase()));

    const dateKey = findKey(['date', 'timestamp', 'time', 'datetime', 'dt']);
    const openKey = findKey(['open', 'o']);
    const highKey = findKey(['high', 'h']);
    const lowKey = findKey(['low', 'l']);
    const closeKey = findKey(['close', 'c', 'adj_close', 'adj close']);
    const volKey = findKey(['volume', 'vol', 'v']);

    if (!dateKey || !openKey || !highKey || !lowKey || !closeKey) {
      throw new InputError(
        'OHLCV CSV must include date (or timestamp), open, high, low, and close columns',
      );
    }

    bars = records.map((rec, i) => {
      const date = String(rec[dateKey] ?? '').trim();
      if (!date) throw new InputError(`Missing date at OHLCV row ${i + 1}`);
      const open = parsePositiveNumber(rec[openKey], 'open', i);
      const high = parsePositiveNumber(rec[highKey], 'high', i);
      const low = parsePositiveNumber(rec[lowKey], 'low', i);
      const close = parsePositiveNumber(rec[closeKey], 'close', i);
      if (high < low) {
        throw new InputError(`OHLCV row ${i + 1} (${date}) has high < low`);
      }
      const volume = volKey ? parseOptionalVolume(rec[volKey], i) : 0;
      return { date, open, high, low, close, volume };
    });
  } else {
    bars = data.map((row, i) => {
      if (row.high < row.low) {
        throw new InputError(`OHLCV row ${i + 1} (${row.date}) has high < low`);
      }
      return {
        date: row.date.trim(),
        open: row.open,
        high: row.high,
        low: row.low,
        close: row.close,
        volume: row.volume ?? 0,
      };
    });
  }

  let wasSorted = false;
  for (let i = 1; i < bars.length; i += 1) {
    if (bars[i].date < bars[i - 1].date) {
      wasSorted = true;
      break;
    }
  }
  if (wasSorted) {
    bars = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  }

  const seenDates = new Set<string>();
  for (const bar of bars) {
    if (seenDates.has(bar.date)) {
      throw new InputError(`Duplicate OHLCV timestamp detected: ${bar.date}`);
    }
    seenDates.add(bar.date);
  }

  return { bars, wasSorted };
}

function computeSma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function computeEma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  const alpha = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    prev = alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

function computeRsiWilder(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] =
    avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] =
      avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * Computes strictly causal desired position (0 = cash, 1 = long) at each bar's CLOSE.
 * Signal at index t uses ONLY bars [0 .. t] and is executed at bar t+1 OPEN.
 */
export function generateCausalSignals(
  bars: OhlcvBar[],
  strategy: SingleStrategy,
  params: StrategyParams,
): Array<0 | 1> {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const signals: Array<0 | 1> = new Array(n).fill(0);

  if (strategy === 'sma_cross') {
    const fast = computeSma(closes, params.fastPeriod);
    const slow = computeSma(closes, params.slowPeriod);
    for (let t = 0; t < n; t += 1) {
      const f = fast[t];
      const s = slow[t];
      signals[t] = f !== null && s !== null && f > s ? 1 : 0;
    }
    return signals;
  }

  if (strategy === 'ema_trend') {
    const fast = computeEma(closes, params.fastPeriod);
    const slow = computeEma(closes, params.slowPeriod);
    for (let t = 0; t < n; t += 1) {
      const f = fast[t];
      const s = slow[t];
      signals[t] = f !== null && s !== null && f > s ? 1 : 0;
    }
    return signals;
  }

  if (strategy === 'bollinger_reversion') {
    const period = params.bollingerPeriod;
    const mult = params.bollingerStdDev;
    let state: 0 | 1 = 0;
    for (let t = period - 1; t < n; t += 1) {
      let sum = 0;
      for (let j = t - period + 1; j <= t; j += 1) sum += closes[j];
      const mean = sum / period;
      let sq = 0;
      for (let j = t - period + 1; j <= t; j += 1) {
        const d = closes[j] - mean;
        sq += d * d;
      }
      const std = Math.sqrt(sq / period);
      const lower = mean - mult * std;
      if (state === 0 && closes[t] < lower) {
        state = 1;
      } else if (state === 1 && closes[t] >= mean) {
        state = 0;
      }
      signals[t] = state;
    }
    return signals;
  }

  if (strategy === 'donchian_breakout') {
    const entryP = params.donchianEntryPeriod;
    const exitP = params.donchianExitPeriod;
    const start = Math.max(entryP, exitP);
    let state: 0 | 1 = 0;
    for (let t = start; t < n; t += 1) {
      let priorHigh = -Infinity;
      for (let j = t - entryP; j < t; j += 1) {
        if (bars[j].high > priorHigh) priorHigh = bars[j].high;
      }
      let priorLow = Infinity;
      for (let j = t - exitP; j < t; j += 1) {
        if (bars[j].low < priorLow) priorLow = bars[j].low;
      }
      if (state === 0 && closes[t] > priorHigh) {
        state = 1;
      } else if (state === 1 && closes[t] < priorLow) {
        state = 0;
      }
      signals[t] = state;
    }
    return signals;
  }

  // rsi_momentum
  const rsi = computeRsiWilder(closes, params.rsiPeriod);
  let state: 0 | 1 = 0;
  for (let t = 0; t < n; t += 1) {
    const r = rsi[t];
    if (r !== null) {
      if (state === 0 && r >= params.rsiLongThreshold) {
        state = 1;
      } else if (state === 1 && r <= params.rsiExitThreshold) {
        state = 0;
      }
    }
    signals[t] = state;
  }
  return signals;
}

function simulateWindow(
  bars: OhlcvBar[],
  signals: Array<0 | 1>,
  startIdx: number,
  endIdx: number,
  opts: {
    initialCapital: number;
    commissionBps: number;
    slippageBps: number;
    annualizationFactor: number;
    riskFreeRatePct: number;
  },
): { metrics: WindowMetrics; trades: TradeRecord[] } {
  const commRate = opts.commissionBps / 10_000;
  const slipRate = opts.slippageBps / 10_000;

  let cash = opts.initialCapital;
  let shares = 0;
  let entryDate = '';
  let entryIdx = -1;
  let entryFillPrice = 0;
  let entryOpenPrice = 0;
  let entryCapitalUsed = 0;
  let entryCommission = 0;
  let entrySlippageCost = 0;

  let barsInPosition = 0;
  let totalCosts = 0;

  const equityCurve: number[] = [];
  const trades: TradeRecord[] = [];

  for (let t = startIdx; t <= endIdx; t += 1) {
    // Strictly causal T+1 open execution: action at bar t open uses signal from bar t-1 close.
    const targetPosition: 0 | 1 = t > 0 ? signals[t - 1] : 0;

    if (targetPosition === 1 && shares === 0) {
      const openPx = bars[t].open;
      const fillPx = openPx * (1 + slipRate);
      entryCapitalUsed = cash;
      shares = cash / (fillPx * (1 + commRate));
      const notional = shares * fillPx;
      entryCommission = notional * commRate;
      entrySlippageCost = shares * (fillPx - openPx);
      totalCosts += entryCommission + entrySlippageCost;
      cash = 0;
      entryDate = bars[t].date;
      entryIdx = t;
      entryFillPrice = fillPx;
      entryOpenPrice = openPx;
    } else if (targetPosition === 0 && shares > 0) {
      const openPx = bars[t].open;
      const fillPx = openPx * (1 - slipRate);
      const grossProceeds = shares * fillPx;
      const exitCommission = grossProceeds * commRate;
      const exitSlippageCost = shares * (openPx - fillPx);
      totalCosts += exitCommission + exitSlippageCost;
      cash = grossProceeds - exitCommission;

      const grossReturnPct = ((openPx - entryOpenPrice) / entryOpenPrice) * 100;
      const netPnl = cash - entryCapitalUsed;
      const netReturnPct = (netPnl / entryCapitalUsed) * 100;
      const tradeCosts =
        entryCommission + entrySlippageCost + exitCommission + exitSlippageCost;

      trades.push({
        entryDate,
        entryPrice: roundTo(entryFillPrice, 4),
        exitDate: bars[t].date,
        exitPrice: roundTo(fillPx, 4),
        holdingBars: Math.max(1, t - entryIdx),
        grossReturnPct: roundTo(grossReturnPct, 4),
        netReturnPct: roundTo(netReturnPct, 4),
        netPnl: roundTo(netPnl, 2),
        totalCosts: roundTo(tradeCosts, 4),
        exitReason: 'signal',
      });
      shares = 0;
    }

    if (shares > 0) {
      barsInPosition += 1;
    }
    equityCurve.push(cash + shares * bars[t].close);
  }

  // Close any open position cleanly at endIdx close for realized end-of-period accounting
  if (shares > 0) {
    const closePx = bars[endIdx].close;
    const fillPx = closePx * (1 - slipRate);
    const grossProceeds = shares * fillPx;
    const exitCommission = grossProceeds * commRate;
    const exitSlippageCost = shares * (closePx - fillPx);
    totalCosts += exitCommission + exitSlippageCost;
    cash = grossProceeds - exitCommission;

    const grossReturnPct = ((closePx - entryOpenPrice) / entryOpenPrice) * 100;
    const netPnl = cash - entryCapitalUsed;
    const netReturnPct = (netPnl / entryCapitalUsed) * 100;
    const tradeCosts =
      entryCommission + entrySlippageCost + exitCommission + exitSlippageCost;

    trades.push({
      entryDate,
      entryPrice: roundTo(entryFillPrice, 4),
      exitDate: bars[endIdx].date,
      exitPrice: roundTo(fillPx, 4),
      holdingBars: Math.max(1, endIdx - entryIdx + 1),
      grossReturnPct: roundTo(grossReturnPct, 4),
      netReturnPct: roundTo(netReturnPct, 4),
      netPnl: roundTo(netPnl, 2),
      totalCosts: roundTo(tradeCosts, 4),
      exitReason: 'end_of_period',
    });
    shares = 0;
    equityCurve[equityCurve.length - 1] = cash;
  }

  const barCount = endIdx - startIdx + 1;
  const finalEquity = equityCurve[equityCurve.length - 1] ?? opts.initialCapital;
  const totalReturnPct = ((finalEquity / opts.initialCapital) - 1) * 100;
  const buyAndHoldReturnPct =
    ((bars[endIdx].close / bars[startIdx].close) - 1) * 100;

  const years = Math.max(1, barCount - 1) / opts.annualizationFactor;
  const cagrPct =
    finalEquity > 0 && years > 0
      ? (Math.pow(finalEquity / opts.initialCapital, 1 / years) - 1) * 100
      : -100;

  // Periodic equity returns
  const returns: number[] = [];
  for (let i = 1; i < equityCurve.length; i += 1) {
    const prev = equityCurve[i - 1];
    returns.push(prev > 0 ? equityCurve[i] / prev - 1 : 0);
  }

  const rfPerBar = opts.riskFreeRatePct / 100 / opts.annualizationFactor;
  const excess = returns.map((r) => r - rfPerBar);
  const meanExcess =
    excess.length > 0 ? excess.reduce((s, v) => s + v, 0) / excess.length : 0;

  let sharpeRatio = 0;
  if (excess.length >= 2) {
    const variance =
      excess.reduce((s, v) => s + (v - meanExcess) ** 2, 0) / (excess.length - 1);
    const std = Math.sqrt(variance);
    if (std > 1e-12) {
      sharpeRatio = (meanExcess / std) * Math.sqrt(opts.annualizationFactor);
    }
  }

  let sortinoRatio: number | null = 0;
  if (excess.length >= 2) {
    const downsideSq =
      excess.reduce((s, v) => s + (v < 0 ? v * v : 0), 0) / excess.length;
    const downsideDev = Math.sqrt(downsideSq);
    if (downsideDev > 1e-12) {
      sortinoRatio = (meanExcess / downsideDev) * Math.sqrt(opts.annualizationFactor);
    } else if (meanExcess > 1e-12) {
      sortinoRatio = null;
    } else {
      sortinoRatio = 0;
    }
  }

  let peak = opts.initialCapital;
  let maxDd = 0;
  for (const eq of equityCurve) {
    if (eq > peak) peak = eq;
    if (peak > 0) {
      const dd = (peak - eq) / peak;
      if (dd > maxDd) maxDd = dd;
    }
  }

  const winningTrades = trades.filter((tr) => tr.netPnl > 0).length;
  const losingTrades = trades.filter((tr) => tr.netPnl < 0).length;
  const winRatePct = trades.length > 0 ? (winningTrades / trades.length) * 100 : 0;

  const grossProfit = trades
    .filter((tr) => tr.netPnl > 0)
    .reduce((s, tr) => s + tr.netPnl, 0);
  const grossLoss = Math.abs(
    trades.filter((tr) => tr.netPnl < 0).reduce((s, tr) => s + tr.netPnl, 0),
  );
  const profitFactor =
    grossLoss > 1e-9
      ? roundTo(grossProfit / grossLoss, 4)
      : grossProfit > 0
        ? null
        : 0;

  const avgTradeReturnPct =
    trades.length > 0
      ? trades.reduce((s, tr) => s + tr.netReturnPct, 0) / trades.length
      : 0;
  const exposurePct = (barsInPosition / barCount) * 100;

  return {
    metrics: {
      startDate: bars[startIdx].date,
      endDate: bars[endIdx].date,
      bars: barCount,
      initialCapital: opts.initialCapital,
      finalEquity: roundTo(finalEquity, 2),
      totalReturnPct: roundTo(totalReturnPct, 4),
      buyAndHoldReturnPct: roundTo(buyAndHoldReturnPct, 4),
      cagrPct: roundTo(cagrPct, 4),
      sharpeRatio: roundTo(sharpeRatio, 4),
      sortinoRatio: sortinoRatio === null ? null : roundTo(sortinoRatio, 4),
      maxDrawdownPct: roundTo(maxDd * 100, 4),
      winRatePct: roundTo(winRatePct, 2),
      profitFactor,
      totalTrades: trades.length,
      winningTrades,
      losingTrades,
      avgTradeReturnPct: roundTo(avgTradeReturnPct, 4),
      exposurePct: roundTo(exposurePct, 2),
      totalCosts: roundTo(totalCosts, 4),
    },
    trades,
  };
}

function buildOverfitAudit(inSample: WindowMetrics, outOfSample: WindowMetrics) {
  const sharpeDecayPct =
    inSample.sharpeRatio > 0.05
      ? roundTo(
          ((inSample.sharpeRatio - outOfSample.sharpeRatio) / inSample.sharpeRatio) * 100,
          2,
        )
      : null;
  const returnDecayPct = roundTo(inSample.cagrPct - outOfSample.cagrPct, 4);

  let overfitRisk: 'low' | 'moderate' | 'high' | 'insufficient_trades';
  let explanation: string;

  if (inSample.totalTrades < 2 || outOfSample.totalTrades < 1) {
    overfitRisk = 'insufficient_trades';
    explanation =
      'Too few in-sample or out-of-sample trades to evaluate statistical generalization reliably.';
  } else if (inSample.sharpeRatio > 0.5 && outOfSample.sharpeRatio <= 0) {
    overfitRisk = 'high';
    explanation =
      'Strong positive in-sample Sharpe collapsed to zero or negative out-of-sample — high overfit risk.';
  } else if (sharpeDecayPct !== null && sharpeDecayPct > 50) {
    overfitRisk = 'high';
    explanation = `Out-of-sample Sharpe decayed by ${sharpeDecayPct}% relative to in-sample (>50% threshold).`;
  } else if (sharpeDecayPct !== null && sharpeDecayPct > 25) {
    overfitRisk = 'moderate';
    explanation = `Out-of-sample Sharpe decayed by ${sharpeDecayPct}% relative to in-sample (25%-50% band).`;
  } else {
    overfitRisk = 'low';
    explanation =
      'Out-of-sample risk-adjusted performance held up consistently relative to the in-sample period.';
  }

  return {
    overfitRisk,
    inSampleSharpe: inSample.sharpeRatio,
    outOfSampleSharpe: outOfSample.sharpeRatio,
    sharpeDecayPct,
    returnDecayPct,
    inSampleTrades: inSample.totalTrades,
    outOfSampleTrades: outOfSample.totalTrades,
    explanation,
  };
}

function evaluateSingleStrategy(
  bars: OhlcvBar[],
  strategy: SingleStrategy,
  params: StrategyParams,
  splitIndex: number,
  opts: {
    initialCapital: number;
    commissionBps: number;
    slippageBps: number;
    annualizationFactor: number;
    riskFreeRatePct: number;
    includeTrades: boolean;
    maxTradesReturned: number;
  },
) {
  const signals = generateCausalSignals(bars, strategy, params);
  const full = simulateWindow(bars, signals, 0, bars.length - 1, opts);
  const isRes = simulateWindow(bars, signals, 0, splitIndex - 1, opts);
  const oosRes = simulateWindow(bars, signals, splitIndex, bars.length - 1, opts);
  const overfitAudit = buildOverfitAudit(isRes.metrics, oosRes.metrics);

  return {
    strategy,
    fullSample: full.metrics,
    inSample: isRes.metrics,
    outOfSample: oosRes.metrics,
    overfitAudit,
    ...(opts.includeTrades
      ? {
          trades: full.trades.slice(0, opts.maxTradesReturned),
          tradesTruncated: full.trades.length > opts.maxTradesReturned,
        }
      : {}),
  };
}

export function backtestOhlcvStrategy(args: Args<'backtest_ohlcv_strategy'>) {
  const params: StrategyParams = { ...DEFAULT_PARAMS, ...(args.params ?? {}) };

  if (params.slowPeriod <= params.fastPeriod) {
    throw new InputError('params.slowPeriod must be strictly greater than params.fastPeriod');
  }
  if (params.rsiLongThreshold <= params.rsiExitThreshold) {
    throw new InputError(
      'params.rsiLongThreshold must be strictly greater than params.rsiExitThreshold',
    );
  }

  const { bars, wasSorted } = parseOhlcvData(args.data);
  const splitIndex = Math.floor(bars.length * args.inSampleRatio);
  if (splitIndex < 10 || bars.length - splitIndex < 5) {
    throw new InputError(
      'Dataset is too short for the requested inSampleRatio (need at least 10 in-sample and 5 out-of-sample bars)',
    );
  }

  const simOpts = {
    initialCapital: args.initialCapital,
    commissionBps: args.commissionBps,
    slippageBps: args.slippageBps,
    annualizationFactor: args.annualizationFactor,
    riskFreeRatePct: args.riskFreeRatePct,
    includeTrades: args.includeTrades,
    maxTradesReturned: args.maxTradesReturned,
  };

  if (args.strategy === 'compare_all') {
    const results = SINGLE_STRATEGIES.map((strat) =>
      evaluateSingleStrategy(bars, strat, params, splitIndex, {
        ...simOpts,
        includeTrades: false,
      }),
    );
    const ranked = [...results].sort((a, b) => {
      if (b.outOfSample.sharpeRatio !== a.outOfSample.sharpeRatio) {
        return b.outOfSample.sharpeRatio - a.outOfSample.sharpeRatio;
      }
      return b.fullSample.sharpeRatio - a.fullSample.sharpeRatio;
    });
    const best = ranked[0];

    return {
      source: 'anti_lookahead_backtest_engine' as const,
      executionModel: 'next_open_t_plus_1_anti_lookahead' as const,
      disclaimer: BACKTEST_DISCLAIMER,
      strategy: 'compare_all' as const,
      dataset: {
        bars: bars.length,
        startDate: bars[0].date,
        endDate: bars[bars.length - 1].date,
        inSampleBars: splitIndex,
        outOfSampleBars: bars.length - splitIndex,
        splitDate: bars[splitIndex].date,
        wasSorted,
      },
      config: {
        initialCapital: args.initialCapital,
        commissionBps: args.commissionBps,
        slippageBps: args.slippageBps,
        inSampleRatio: args.inSampleRatio,
        annualizationFactor: args.annualizationFactor,
        riskFreeRatePct: args.riskFreeRatePct,
        params,
      },
      bestStrategy: best.strategy,
      ranking: ranked,
      summary: {
        bestStrategy: best.strategy,
        bestOutOfSampleSharpe: best.outOfSample.sharpeRatio,
        bestFullSampleCagrPct: best.fullSample.cagrPct,
        bestMaxDrawdownPct: best.fullSample.maxDrawdownPct,
        overfitRisk: best.overfitAudit.overfitRisk,
      },
    };
  }

  const evaluated = evaluateSingleStrategy(bars, args.strategy, params, splitIndex, simOpts);

  return {
    source: 'anti_lookahead_backtest_engine' as const,
    executionModel: 'next_open_t_plus_1_anti_lookahead' as const,
    disclaimer: BACKTEST_DISCLAIMER,
    dataset: {
      bars: bars.length,
      startDate: bars[0].date,
      endDate: bars[bars.length - 1].date,
      inSampleBars: splitIndex,
      outOfSampleBars: bars.length - splitIndex,
      splitDate: bars[splitIndex].date,
      wasSorted,
    },
    config: {
      initialCapital: args.initialCapital,
      commissionBps: args.commissionBps,
      slippageBps: args.slippageBps,
      inSampleRatio: args.inSampleRatio,
      annualizationFactor: args.annualizationFactor,
      riskFreeRatePct: args.riskFreeRatePct,
      params,
    },
    ...evaluated,
    summary: {
      strategy: evaluated.strategy,
      totalReturnPct: evaluated.fullSample.totalReturnPct,
      cagrPct: evaluated.fullSample.cagrPct,
      sharpeRatio: evaluated.fullSample.sharpeRatio,
      sortinoRatio: evaluated.fullSample.sortinoRatio,
      maxDrawdownPct: evaluated.fullSample.maxDrawdownPct,
      winRatePct: evaluated.fullSample.winRatePct,
      profitFactor: evaluated.fullSample.profitFactor,
      totalTrades: evaluated.fullSample.totalTrades,
      overfitRisk: evaluated.overfitAudit.overfitRisk,
    },
  };
}
