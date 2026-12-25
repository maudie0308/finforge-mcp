import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { Actor } from 'apify';
import { actions, maxBytes, schemas, InputError, UpstreamError } from '../src/schemas.js';
import { convertFxRates, type FetchLike } from '../src/tools/fx.js';
import { fetchWorldbankMacro } from '../src/tools/macro.js';
import {
  BACKTEST_DISCLAIMER,
  backtestOhlcvStrategy,
  generateCausalSignals,
  SINGLE_STRATEGIES,
  type OhlcvBar,
} from '../src/tools/backtest.js';
import { modelSaasEconomics } from '../src/tools/saas.js';
import {
  validateFinancialIds,
  validateIban,
  validateCardMasked,
  validateEuVat,
  validateLei,
} from '../src/tools/validate.js';
import { createApp } from '../src/mcp.js';
import { execute } from '../src/execute.js';
import { chargeSuccess, events } from '../src/billing.js';

function makeCyclicalOhlcv(count = 90): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let prevClose = 100;
  const start = Date.UTC(2025, 0, 1);
  for (let i = 0; i < count; i += 1) {
    const dt = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    // Multi-wave trend + oscillation so all 5 strategies generate entries and exits
    const drift = 0.12;
    const wave = Math.sin(i / 5.5) * 4.5 + Math.cos(i / 11) * 2.5;
    const open = Number(prevClose.toFixed(4));
    const close = Number(Math.max(10, 100 + i * drift + wave).toFixed(4));
    const high = Number((Math.max(open, close) * 1.012).toFixed(4));
    const low = Number((Math.min(open, close) * 0.988).toFixed(4));
    bars.push({ date: dt, open, high, low, close, volume: 1000 + i * 25 });
    prevClose = close;
  }
  return bars;
}

function mockJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ---------------------------------------------------------------------------
// 1. convert_fx_rates
// ---------------------------------------------------------------------------

test('convert_fx_rates: deterministic customRates single-date with exact bps spread & cross-rate normalization', async () => {
  const res = await convertFxRates(
    schemas.convert_fx_rates.parse({
      amount: 10000,
      base: 'usd',
      symbols: ['eur', 'gbp'],
      spreadBps: 50,
      date: '2025-03-10',
      customRates: { EUR: 0.9, GBP: 0.8 },
    }),
  );

  assert.equal(res.source, 'custom_rates');
  assert.equal(res.mode, 'single');
  assert.equal(res.base, 'USD');
  assert.equal(res.date, '2025-03-10');
  assert.equal(res.conversions!.length, 2);

  const eur = res.conversions!.find((c) => c.currency === 'EUR')!;
  assert.equal(eur.rate, 0.9);
  assert.equal(eur.midAmount, 9000);
  // 50 bps = 0.50% -> effectiveRate = 0.9 * 0.995 = 0.8955 -> effectiveAmount = 8955
  assert.equal(eur.effectiveRate, 0.8955);
  assert.equal(eur.effectiveAmount, 8955);
  assert.equal(eur.spreadCostBase, 50);
  assert.equal(eur.spreadCostQuote, 45);

  // Cross-rate normalization when base is present in customRates with value != 1
  const cross = await convertFxRates(
    schemas.convert_fx_rates.parse({
      amount: 100,
      base: 'EUR',
      symbols: ['USD', 'GBP'],
      customRates: { USD: 1, EUR: 0.8, GBP: 0.64 },
    }),
  );
  const crossUsd = cross.conversions!.find((c) => c.currency === 'USD')!;
  const crossGbp = cross.conversions!.find((c) => c.currency === 'GBP')!;
  assert.equal(crossUsd.rate, 1.25);
  assert.equal(crossUsd.midAmount, 125);
  assert.equal(crossGbp.rate, 0.8);
  assert.equal(crossGbp.midAmount, 80);
});

test('convert_fx_rates: deterministic customRates historical range & summary stats', async () => {
  const res = await convertFxRates(
    schemas.convert_fx_rates.parse({
      amount: 1000,
      base: 'USD',
      symbols: ['EUR'],
      startDate: '2025-01-01',
      endDate: '2025-01-03',
      spreadBps: 100,
      customRates: {
        '2025-01-01': { EUR: 0.9 },
        '2025-01-02': { EUR: 0.95 },
        '2025-01-03': { EUR: 0.99 },
        '2025-01-04': { EUR: 1.05 }, // outside endDate
      },
    }),
  );

  assert.equal(res.source, 'custom_rates');
  assert.equal(res.mode, 'range');
  assert.equal(res.historical!.length, 1);
  const eur = res.historical![0];
  assert.equal(eur.observations, 3);
  assert.equal(eur.startRate, 0.9);
  assert.equal(eur.endRate, 0.99);
  assert.equal(eur.minRate, 0.9);
  assert.equal(eur.maxRate, 0.99);
  assert.equal(eur.avgRate, 0.946667);
  assert.equal(eur.periodChangePct, 10);
  // 100 bps = 1% spread on 2025-01-01 (rate 0.9 -> 0.891 -> 891)
  assert.equal(eur.series[0].effectiveAmount, 891);
});

test('convert_fx_rates: live Frankfurter API path (single, range, and error mapping)', async () => {
  const calls: string[] = [];
  const fakeFetch: FetchLike = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('2025-01-01..2025-01-03')) {
      return mockJsonResponse(200, {
        amount: 1,
        base: 'USD',
        start_date: '2025-01-01',
        end_date: '2025-01-03',
        rates: {
          '2025-01-01': { EUR: 0.91 },
          '2025-01-03': { EUR: 0.93 },
        },
      });
    }
    if (url.includes('to=ZZZ')) {
      return mockJsonResponse(404, { message: 'not found' });
    }
    if (url.includes('2025-02-01')) {
      return mockJsonResponse(503, { error: 'unavailable' });
    }
    return mockJsonResponse(200, {
      amount: 1,
      base: 'USD',
      date: '2025-04-01',
      rates: { EUR: 0.92, JPY: 150 },
    });
  };

  const single = await convertFxRates(
    schemas.convert_fx_rates.parse({ amount: 500, base: 'USD', symbols: ['EUR', 'JPY'] }),
    fakeFetch,
  );
  assert.equal(single.source, 'frankfurter_ecb');
  assert.equal(single.date, '2025-04-01');
  assert.equal(single.conversions!.find((c) => c.currency === 'JPY')!.midAmount, 75000);
  assert.match(calls[0], /^https:\/\/api\.frankfurter\.app\/latest\?from=USD&to=EUR%2CJPY$/);

  const range = await convertFxRates(
    schemas.convert_fx_rates.parse({
      amount: 100,
      base: 'USD',
      symbols: ['EUR'],
      startDate: '2025-01-01',
      endDate: '2025-01-03',
    }),
    fakeFetch,
  );
  assert.equal(range.mode, 'range');
  assert.equal(range.historical![0].observations, 2);

  await assert.rejects(
    convertFxRates(schemas.convert_fx_rates.parse({ base: 'USD', symbols: ['ZZZ'] }), fakeFetch),
    InputError,
  );
  await assert.rejects(
    convertFxRates(schemas.convert_fx_rates.parse({ base: 'USD', date: '2025-02-01' }), fakeFetch),
    UpstreamError,
  );
  await assert.rejects(
    convertFxRates(schemas.convert_fx_rates.parse({ base: 'USD', date: '2025-02-30' }), fakeFetch),
    /Invalid calendar date/,
  );
  await assert.rejects(
    convertFxRates(
      schemas.convert_fx_rates.parse({
        base: 'USD',
        startDate: '2025-05-01',
        endDate: '2025-01-01',
      }),
      fakeFetch,
    ),
    /on or before/,
  );
});

// ---------------------------------------------------------------------------
// 2. fetch_worldbank_macro
// ---------------------------------------------------------------------------

test('fetch_worldbank_macro: mockSeries YoY deltas, CAGR for level vs null for percent, missing years', async () => {
  // Level indicator (GDP) -> computes CAGR
  const gdp = await fetchWorldbankMacro(
    schemas.fetch_worldbank_macro.parse({
      indicator: 'GDP',
      countries: ['USA'],
      startYear: 2020,
      endYear: 2023,
      mockSeries: [
        { country: 'USA', countryName: 'United States', year: 2020, value: 100 },
        { country: 'USA', countryName: 'United States', year: 2021, value: 110 },
        { country: 'USA', countryName: 'United States', year: 2022, value: null },
        { country: 'USA', countryName: 'United States', year: 2023, value: 133.1 },
      ],
    }),
  );

  assert.equal(gdp.source, 'mock_series');
  assert.equal(gdp.indicatorCode, 'NY.GDP.MKTP.CD');
  assert.equal(gdp.unitType, 'level');
  const us = gdp.countries[0];
  assert.equal(us.observations, 3);
  assert.equal(us.missingCount, 1);
  assert.equal(us.series[1].yoyDelta, 10);
  assert.equal(us.series[1].yoyGrowthPct, 10);
  // 2022 is missing, so 2023 is NOT consecutive with 2021 -> yoyDelta/yoyGrowthPct must be null
  assert.equal(us.series[2].yoyDelta, null);
  assert.equal(us.series[2].yoyGrowthPct, null);
  // 100 -> 133.1 over 3 years = exact 10% CAGR
  assert.equal(us.cagrPct, 10);
  assert.equal(us.totalChangePct, 33.1);

  // Percent indicator (CPI_INFLATION) -> cagrPct is null
  const cpi = await fetchWorldbankMacro(
    schemas.fetch_worldbank_macro.parse({
      indicator: 'CPI_INFLATION',
      countries: ['DEU'],
      startYear: 2021,
      endYear: 2023,
      mockSeries: [
        { country: 'DEU', year: 2021, value: 3.1 },
        { country: 'DEU', year: 2022, value: 6.9 },
        { country: 'DEU', year: 2023, value: 5.9 },
      ],
    }),
  );
  assert.equal(cpi.indicatorCode, 'FP.CPI.TOTL.ZG');
  assert.equal(cpi.unitType, 'percent');
  assert.equal(cpi.countries[0].cagrPct, null);
  assert.equal(cpi.countries[0].series[2].yoyDelta, -1);
});

test('fetch_worldbank_macro: live World Bank v2 API fetch, raw indicator code & error handling', async () => {
  const fakeFetch: FetchLike = async (input) => {
    const url = String(input);
    if (url.includes('BAD_IND')) {
      return mockJsonResponse(200, [
        { message: [{ id: '120', key: 'Invalid value', value: 'The provided parameter value is not valid' }] },
      ]);
    }
    return mockJsonResponse(200, [
      { page: 1, pages: 1, total: 2 },
      [
        {
          indicator: { id: 'NY.GDP.PCAP.CD', value: 'GDP per capita (current US$)' },
          country: { id: 'US', value: 'United States' },
          countryiso3code: 'USA',
          date: '2023',
          value: 81695.19,
        },
        {
          indicator: { id: 'NY.GDP.PCAP.CD', value: 'GDP per capita (current US$)' },
          country: { id: 'US', value: 'United States' },
          countryiso3code: 'USA',
          date: '2022',
          value: 76329.58,
        },
      ],
    ]);
  };

  const res = await fetchWorldbankMacro(
    schemas.fetch_worldbank_macro.parse({
      indicator: 'NY.GDP.PCAP.CD',
      countries: ['USA'],
      startYear: 2022,
      endYear: 2023,
    }),
    fakeFetch,
  );
  assert.equal(res.source, 'worldbank_v2');
  assert.equal(res.indicatorName, 'GDP per capita (current US$)');
  assert.equal(res.countries[0].series[0].year, 2022);
  assert.equal(res.countries[0].series[1].year, 2023);
  assert.ok(res.countries[0].series[1].yoyGrowthPct! > 7);

  await assert.rejects(
    fetchWorldbankMacro(
      schemas.fetch_worldbank_macro.parse({ indicator: 'BAD_IND', countries: ['USA'] }),
      fakeFetch,
    ),
    InputError,
  );
  await assert.rejects(
    fetchWorldbankMacro(
      schemas.fetch_worldbank_macro.parse({
        indicator: 'GDP',
        countries: ['USA'],
        startYear: 2024,
        endYear: 2020,
      }),
      fakeFetch,
    ),
    /less than or equal/,
  );
});

// ---------------------------------------------------------------------------
// 3. backtest_ohlcv_strategy
// ---------------------------------------------------------------------------

test('backtest_ohlcv_strategy: strict anti-lookahead guarantee across ALL 5 strategies', () => {
  const bars = makeCyclicalOhlcv(80);
  const cutoff = 45;
  const mutated: OhlcvBar[] = bars.map((b, i) =>
    i > cutoff
      ? {
          ...b,
          open: b.open * 4,
          high: b.high * 4.5,
          low: b.low * 3.5,
          close: b.close * 4.2,
        }
      : { ...b },
  );

  const params = {
    fastPeriod: 5,
    slowPeriod: 15,
    bollingerPeriod: 12,
    bollingerStdDev: 1.5,
    donchianEntryPeriod: 10,
    donchianExitPeriod: 5,
    rsiPeriod: 10,
    rsiLongThreshold: 55,
    rsiExitThreshold: 45,
  };

  for (const strategy of SINGLE_STRATEGIES) {
    const sigOrig = generateCausalSignals(bars, strategy, params);
    const sigMut = generateCausalSignals(mutated, strategy, params);
    assert.deepEqual(
      sigOrig.slice(0, cutoff + 1),
      sigMut.slice(0, cutoff + 1),
      `Lookahead detected in ${strategy}`,
    );

    const resOrig = backtestOhlcvStrategy(
      schemas.backtest_ohlcv_strategy.parse({
        data: bars,
        strategy,
        params,
        commissionBps: 10,
        slippageBps: 5,
      }),
    );
    assert.equal(resOrig.disclaimer, BACKTEST_DISCLAIMER);
    assert.equal(resOrig.executionModel, 'next_open_t_plus_1_anti_lookahead');
    assert.equal(resOrig.dataset.bars, 80);
    assert.ok('fullSample' in resOrig);
    assert.ok(Number.isFinite(resOrig.fullSample.sharpeRatio));
    assert.ok(Number.isFinite(resOrig.fullSample.maxDrawdownPct));
    assert.ok(resOrig.fullSample.maxDrawdownPct >= 0);
    assert.ok(resOrig.overfitAudit);
  }
});

test('backtest_ohlcv_strategy: exact T+1 next-open execution, commission/slippage math, CSV & compare_all', () => {
  // Construct 25-bar dataset: flat 100 for 10 bars, jump at bar 10 close (SMA2 > SMA4 triggers at bar 10 close),
  // so entry MUST execute at bar 11 OPEN (120), then drop at bar 15 close -> exit at bar 16 OPEN (150)!
  const closes = [
    100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
    110, 125, 130, 135, 140, 100, 95, 95, 95, 95,
    95, 95, 95, 95, 95,
  ];
  const opens = [
    100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
    100, 120, 126, 131, 136, 139, 150, 95, 95, 95,
    95, 95, 95, 95, 95,
  ];
  const csvLines = ['date,open,high,low,close,volume'];
  for (let i = 0; i < closes.length; i += 1) {
    const dt = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    const hi = Math.max(opens[i], closes[i]) + 1;
    const lo = Math.min(opens[i], closes[i]) - 1;
    csvLines.push(`${dt},${opens[i]},${hi},${lo},${closes[i]},1000`);
  }

  // Zero-cost check first to verify exact T+1 open prices
  const zeroCost = backtestOhlcvStrategy(
    schemas.backtest_ohlcv_strategy.parse({
      data: csvLines.join('\n'),
      strategy: 'sma_cross',
      params: { fastPeriod: 2, slowPeriod: 4 },
      initialCapital: 10000,
      commissionBps: 0,
      slippageBps: 0,
    }),
  );
  // At bar 10 close (2025-01-11): SMA2 = (100+110)/2 = 105 > SMA4 = 102.5 -> signal=1 -> entry at bar 11 (2025-01-12) OPEN = 120!
  assert.ok('fullSample' in zeroCost && zeroCost.trades);
  assert.equal(zeroCost.trades.length, 1);
  assert.equal(zeroCost.trades[0].entryDate, '2025-01-12');
  assert.equal(zeroCost.trades[0].entryPrice, 120);
  // At bar 15 close (2025-01-16): SMA2=(140+100)/2=120, SMA4=(130+135+140+100)/4=126.25 -> signal=0 -> exit at bar 16 (2025-01-17) OPEN = 150!
  assert.equal(zeroCost.trades[0].exitDate, '2025-01-17');
  assert.equal(zeroCost.trades[0].exitPrice, 150);
  assert.equal(zeroCost.trades[0].netReturnPct, 25);
  assert.equal(zeroCost.fullSample.finalEquity, 12500);
  assert.equal(zeroCost.fullSample.winRatePct, 100);

  // Now verify slippage + commission reduce final equity deterministically
  const withCosts = backtestOhlcvStrategy(
    schemas.backtest_ohlcv_strategy.parse({
      data: csvLines.join('\n'),
      strategy: 'sma_cross',
      params: { fastPeriod: 2, slowPeriod: 4 },
      initialCapital: 10000,
      commissionBps: 100, // 1%
      slippageBps: 100,   // 1%
    }),
  );
  assert.ok('fullSample' in withCosts && withCosts.trades);
  assert.equal(withCosts.trades[0].entryPrice, 121.2); // 120 * 1.01
  assert.equal(withCosts.trades[0].exitPrice, 148.5);  // 150 * 0.99
  assert.ok(withCosts.fullSample.finalEquity < 12500);
  assert.ok(withCosts.fullSample.totalCosts > 0);

  // compare_all returns all 5 strategies ranked
  const cmp = backtestOhlcvStrategy(
    schemas.backtest_ohlcv_strategy.parse({
      data: makeCyclicalOhlcv(70),
      strategy: 'compare_all',
      params: { fastPeriod: 4, slowPeriod: 12, bollingerPeriod: 10, donchianEntryPeriod: 8, donchianExitPeriod: 4 },
    }),
  );
  assert.equal(cmp.strategy, 'compare_all');
  assert.ok('ranking' in cmp);
  assert.equal(cmp.ranking.length, 5);
  assert.ok(SINGLE_STRATEGIES.includes(cmp.bestStrategy));

  // Validation failures
  assert.throws(
    () =>
      backtestOhlcvStrategy(
        schemas.backtest_ohlcv_strategy.parse({
          data: makeCyclicalOhlcv(30),
          params: { fastPeriod: 20, slowPeriod: 10 },
        }),
      ),
    /slowPeriod/,
  );
});

// ---------------------------------------------------------------------------
// 4. model_saas_economics
// ---------------------------------------------------------------------------

test('model_saas_economics: textbook unit economics, 24-month cohorts, runway & sensitivity matrix', () => {
  const res = modelSaasEconomics(
    schemas.model_saas_economics.parse({
      startingMrr: 1000,
      monthlyNewCustomers: 20,
      arpu: 50,
      monthlyChurnPct: 5,
      grossMarginPct: 80,
      cac: 200,
      monthlyFixedCosts: 5000,
      startingCash: 40000,
      months: 24,
    }),
  );

  // Exact unit economics:
  // Monthly GP/customer = 50 * 0.8 = 40
  // Avg lifetime = 1 / 0.05 = 20 months
  // LTV = 40 / 0.05 = 800
  // LTV/CAC = 800 / 200 = 4.0
  // CAC Payback = 200 / 40 = 5.0 months
  // Steady-state MRR = (20 * 50) / 0.05 = 20,000
  assert.equal(res.unitEconomics.monthlyGrossProfitPerCustomer, 40);
  assert.equal(res.unitEconomics.avgCustomerLifetimeMonths, 20);
  assert.equal(res.unitEconomics.ltv, 800);
  assert.equal(res.unitEconomics.ltvToCacRatio, 4);
  assert.equal(res.unitEconomics.cacPaybackMonths, 5);
  assert.equal(res.unitEconomics.steadyStateMrr, 20000);
  assert.equal(res.unitEconomics.ltvCacHealth, 'healthy');
  assert.equal(res.unitEconomics.paybackHealth, 'strong');

  // Month 1 exact check:
  // churnedMrr = 1000 * 0.05 = 50, newMrr = 20 * 50 = 1000 -> endingMrr = 1950
  // grossProfit = 1950 * 0.8 = 1560, cacSpend = 20 * 200 = 4000, fixed = 5000
  // netCashFlow = 1560 - 4000 - 5000 = -7440 -> endingCash = 32560
  const m1 = res.monthlyProjection[0];
  assert.equal(m1.endingMrr, 1950);
  assert.equal(m1.arr, 23400);
  assert.equal(m1.netCashFlow, -7440);
  assert.equal(m1.endingCash, 32560);

  assert.equal(res.monthlyProjection.length, 24);
  assert.equal(res.summary.arrMonth12, res.monthlyProjection[11].arr);
  assert.equal(res.summary.arrMonth24, res.monthlyProjection[23].arr);
  assert.ok(res.summary.breakEvenMonth !== null && res.summary.breakEvenMonth <= 24);

  // 3x3 sensitivity matrix monotonicity
  assert.equal(res.sensitivityMatrix.length, 3);
  assert.equal(res.sensitivityMatrix[0].scenarios.length, 3);
  const lowChurnArr24 = res.sensitivityMatrix[0].scenarios[1].arrMonth24!;
  const highChurnArr24 = res.sensitivityMatrix[2].scenarios[1].arrMonth24!;
  assert.ok(lowChurnArr24 > highChurnArr24);

  // Depleted runway test: $10,000 cash burning $4,000/month -> exact 2.5 months runway
  const burning = modelSaasEconomics(
    schemas.model_saas_economics.parse({
      startingMrr: 0,
      monthlyNewCustomers: 0,
      arpu: 50,
      monthlyChurnPct: 0,
      grossMarginPct: 80,
      cac: 0,
      monthlyFixedCosts: 4000,
      startingCash: 10000,
    }),
  );
  assert.equal(burning.unitEconomics.ltv, null);
  assert.equal(burning.summary.runwayStatus, 'depleted');
  assert.equal(burning.summary.runwayMonths, 2.5);
  assert.equal(burning.summary.breakEvenMonth, null);
});

// ---------------------------------------------------------------------------
// 5. validate_financial_ids (IBAN, PCI-safe Card Luhn, EU VAT, LEI, Invoices)
// ---------------------------------------------------------------------------

test('validate_financial_ids: IBAN ISO 13616, LEI ISO 17442, EU VAT, invoice math & strict PCI card masking', () => {
  // IBAN edge cases
  assert.equal(validateIban('DE89 3704 0044 0532 0130 00').valid, true);
  assert.equal(validateIban('GB29 NWBK 6016 1331 9268 19').valid, true);
  assert.equal(validateIban('FR7630006000011234567890189').valid, true);
  assert.equal(validateIban('DE89370400440532013001').valid, false); // bad mod-97
  assert.equal(validateIban('DE00370400440532013000').valid, false); // check digits 00
  assert.equal(validateIban('DE8937040044053201300').valid, false);  // wrong length
  assert.equal(validateIban('XX89370400440532013000').valid, false); // unknown country

  // LEI edge cases
  assert.equal(validateLei('5493001KJTIIGC8Y1R12').valid, true);
  assert.equal(validateLei('HWUPKR0MPOU8FGXBT394').valid, true);
  assert.equal(validateLei('5493001KJTIIGC8Y1R13').valid, false); // bad mod-97
  assert.equal(validateLei('5493001KJTIIGC8Y1R00').valid, false); // check digits 00
  assert.equal(validateLei('5493001KJTIIGC8Y1R1').valid, false);  // 19 chars

  // EU VAT edge cases
  assert.equal(validateEuVat('DE123456789').valid, true);
  assert.equal(validateEuVat('NL123456789B01').valid, true);
  assert.equal(validateEuVat('EL123456789').valid, true);
  assert.equal(validateEuVat('XI123456789').valid, true);
  const gr = validateEuVat('GR123456789');
  assert.equal(gr.valid, false);
  assert.match(gr.errors[0], /EL/);
  const gb = validateEuVat('GB123456789');
  assert.equal(gb.valid, false);
  assert.match(gb.errors[0], /post-Brexit/);

  // Card Luhn & PCI-safe masking (never echo full digits!)
  const visaPan = '4242421234564246'; // let's verify Luhn via known valid PANs below
  const validVisa = validateCardMasked('4242 4242 4242 4242', 0);
  assert.equal(validVisa.valid, true);
  assert.equal(validVisa.network, 'Visa');
  assert.equal(validVisa.masked, '424242******4242');
  assert.equal(validVisa.bin, '424242');
  assert.equal(validVisa.last4, '4242');

  const validAmex = validateCardMasked('378282246310005', 1);
  assert.equal(validAmex.valid, true);
  assert.equal(validAmex.network, 'American Express');
  assert.equal(validAmex.masked, '378282*****0005');

  const badCard = validateCardMasked('4242424242424243', 2);
  assert.equal(badCard.valid, false);
  assert.equal(badCard.luhnValid, false);

  const nonDigitCard = validateCardMasked('4242-ABCD-9999-1111', 3);
  assert.equal(nonDigitCard.valid, false);
  assert.equal(nonDigitCard.masked, '[REDACTED]');

  // Full batch check + strict check that sensitive middle digits NEVER appear in serialized JSON
  const secretCard = '5555554444444444';
  const batch = validateFinancialIds(
    schemas.validate_financial_ids.parse({
      ibans: ['DE89370400440532013000', 'DE89370400440532013001'],
      cards: [secretCard, '378282246310005', '4242-BAD-9999', visaPan],
      euVats: ['DE123456789', 'DE12345'],
      leis: ['5493001KJTIIGC8Y1R12'],
      invoices: [
        {
          invoiceId: 'INV-OK',
          currency: 'EUR',
          lineItems: [
            { description: 'Seats', quantity: 10, unitPrice: 50, discountPct: 10, claimedLineTotal: 450 },
            { description: 'Setup', quantity: 1, unitPrice: 100, discountAmount: 20, claimedLineTotal: 80 },
          ],
          invoiceTaxRatePct: 20,
          shippingAmount: 15,
          claimedSubtotal: 530,
          claimedTax: 106,
          claimedTotal: 651,
        },
        {
          invoiceId: 'INV-BAD',
          lineItems: [
            { description: 'Item', quantity: 2, unitPrice: 100, claimedLineTotal: 199 },
          ],
          invoiceTaxRatePct: 10,
          claimedSubtotal: 200,
          claimedTax: 15,
          claimedTotal: 215,
        },
      ],
    }),
  );

  const serialized = JSON.stringify(batch);
  assert.ok(!serialized.includes(secretCard), 'Must NEVER echo full card number');
  assert.ok(!serialized.includes('444444'), 'Must NEVER echo masked middle digits');
  assert.ok(!serialized.includes('378282246310005'), 'Must NEVER echo Amex PAN');
  assert.ok(!serialized.includes('4242-BAD-9999'), 'Must NEVER echo raw malformed card input');
  assert.equal(batch.invoices![0].valid, true);
  assert.equal(batch.invoices![1].valid, false);
  assert.equal(batch.invoices![1].lineIssues.length, 1);
  assert.equal(batch.invoices![1].discrepancies.length, 2); // tax & total mismatch
  assert.equal(batch.summary.byCategory.ibans.valid, 1);
  assert.equal(batch.summary.byCategory.ibans.invalid, 1);

  // Empty batch throws InputError
  assert.throws(() => validateFinancialIds(schemas.validate_financial_ids.parse({})), InputError);
});

// ---------------------------------------------------------------------------
// 6. Prefills, Billing, Live HTTP (/health, /openapi.json, /mcp, /api/tools/*) & Batch Mode
// ---------------------------------------------------------------------------

test('Apify console prefills validate AND execute offline for all 5 actions', async (t) => {
  t.mock.method(Actor, 'isAtHome', () => false);
  const ui = JSON.parse(await readFile('.actor/input_schema.json', 'utf8'));
  assert.deepEqual(ui.properties.action.enum, actions);
  const blockNetwork: FetchLike = async () => {
    throw new Error('Network should NOT be called for offline-safe prefills');
  };
  for (const name of actions) {
    const prefill = ui.properties[name].prefill;
    schemas[name].parse(prefill);
    const out = await execute(name, prefill, { fetchFn: blockNetwork });
    assert.equal(out.action, name);
  }
});

test('Non-billable validation/runtime failures never charge; successes charge exact PPE events', async (t) => {
  t.mock.method(Actor, 'isAtHome', () => true);
  const charge = t.mock.method(Actor, 'charge', async () => {
    throw new Error('Unconfigured');
  });
  const warning = t.mock.method(console, 'warn', () => {});

  await chargeSuccess('convert_fx_rates', 0);
  await assert.rejects(execute('convert_fx_rates', { base: 'INVALID_CODE' }));
  await assert.rejects(execute('fetch_worldbank_macro', { startYear: 2025, endYear: 2020 }));
  await assert.rejects(execute('backtest_ohlcv_strategy', { data: 'bad,csv\n1,2' }));
  await assert.rejects(execute('model_saas_economics', { arpu: -10 }));
  await assert.rejects(execute('validate_financial_ids', {}));
  assert.equal(charge.mock.callCount(), 0);

  for (const action of actions) {
    await chargeSuccess(action, 256);
  }
  assert.deepEqual(
    charge.mock.calls.map((c) => c.arguments[0]),
    [
      { eventName: 'fx-converted', count: 1 },
      { eventName: 'macro-fetched', count: 1 },
      { eventName: 'strategy-backtested', count: 1 },
      { eventName: 'saas-modeled', count: 1 },
      { eventName: 'financial-ids-validated', count: 1 },
    ],
  );
  assert.equal(Object.values(events).length, 5);
  assert.equal(warning.mock.callCount(), 5);
});

test('Live HTTP /health, /openapi.json, stateless /mcp, /api/tools/* and error status codes', async (t) => {
  t.mock.method(Actor, 'isAtHome', () => false);
  const charge = t.mock.method(Actor, 'charge', async () => {});

  const fakeFetch: FetchLike = async (input) => {
    const url = String(input);
    if (url.includes('2025-01-09')) {
      return mockJsonResponse(503, { error: 'upstream down' });
    }
    return mockJsonResponse(200, {
      amount: 1,
      base: 'USD',
      date: '2025-04-01',
      rates: { EUR: 0.91 },
    });
  };

  const server = createApp(fakeFetch).listen(0, '127.0.0.1');
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeAllConnections();
      }),
  );
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const url = 'http://127.0.0.1:' + addr.port;

  // Health & root probes
  for (const p of ['/', '/health']) {
    const res = await fetch(url + p, {
      headers: { 'x-apify-container-server-readiness-probe': '1' },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      status: 'ok',
      server: 'finforge-mcp',
      version: '1.0.0',
      tools: actions,
    });
  }

  // OpenAPI 3.1.0 endpoint
  const specRes = await fetch(url + '/openapi.json');
  assert.equal(specRes.status, 200);
  const spec = (await specRes.json()) as { openapi: string; paths: Record<string, unknown> };
  assert.equal(spec.openapi, '3.1.0');
  for (const tool of actions) {
    assert.ok(spec.paths['/api/tools/' + tool], `OpenAPI missing /api/tools/${tool}`);
  }
  assert.ok(spec.paths['/mcp']);
  assert.ok(spec.paths['/health']);

  const post = (p: string, body: unknown) =>
    fetch(url + p, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(body),
    });

  async function rpc(id: number, method: string, params: object, expectToolError = false) {
    const res = await post('/mcp', { jsonrpc: '2.0', id, method, params });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('mcp-session-id'), null);
    const body = (await res.json()) as { id: number; result?: { isError?: boolean; content?: Array<{ text: string }>; structuredContent?: Record<string, unknown> }; error?: unknown };
    assert.equal(body.id, id);
    assert.ok(body.result, JSON.stringify(body.error));
    assert.equal(Boolean(body.result.isError), expectToolError);
    return body.result;
  }

  // Stateless MCP initialize + tools/list + parallel tools/call
  const init = (await rpc(1, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'finforge-tests', version: '1.0.0' },
  })) as { serverInfo: { name: string } };
  assert.equal(init.serverInfo.name, 'finforge-mcp');

  const listed = (await rpc(2, 'tools/list', {})) as { tools: Array<{ name: string; inputSchema: object }> };
  assert.deepEqual(
    listed.tools.map((x) => x.name).sort(),
    [...actions].sort(),
  );
  for (const tDef of listed.tools) {
    assert.ok(tDef.inputSchema && typeof tDef.inputSchema === 'object');
  }

  const [fxRes, saasRes, idRes] = await Promise.all([
    rpc(3, 'tools/call', {
      name: 'convert_fx_rates',
      arguments: { amount: 1000, base: 'USD', symbols: ['EUR'], customRates: { EUR: 0.92 } },
    }),
    rpc(4, 'tools/call', {
      name: 'model_saas_economics',
      arguments: { startingMrr: 2000, monthlyNewCustomers: 20, arpu: 50, monthlyChurnPct: 5, grossMarginPct: 80, cac: 200, monthlyFixedCosts: 5000, startingCash: 40000 },
    }),
    rpc(5, 'tools/call', {
      name: 'validate_financial_ids',
      arguments: { ibans: ['DE89370400440532013000'], cards: ['4242424242424242'] },
    }),
  ]);
  assert.equal(JSON.parse(fxRes.content![0].text).conversions[0].midAmount, 920);
  assert.equal((saasRes.structuredContent!.unitEconomics as { ltv: number }).ltv, 800);
  assert.equal((idRes.structuredContent!.summary as { totalValid: number }).totalValid, 2);

  // MCP tool error returns isError: true cleanly
  const errCall = await rpc(
    6,
    'tools/call',
    { name: 'validate_financial_ids', arguments: {} },
    true,
  );
  assert.match(errCall.content![0].text, /Provide at least one item/);

  // MCP GET SSE & DELETE & 405
  const stream = await fetch(url + '/mcp', { headers: { Accept: 'text/event-stream' } });
  assert.equal(stream.status, 200);
  await stream.body?.cancel();
  assert.equal((await fetch(url + '/mcp', { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(url + '/mcp', { method: 'PUT' })).status, 405);

  // Direct REST /api/tools/*
  const restFx = await post('/api/tools/convert_fx_rates', {
    amount: 100,
    base: 'USD',
    symbols: ['EUR'],
  });
  assert.equal(restFx.status, 200);
  assert.equal(((await restFx.json()) as { conversions: Array<{ midAmount: number }> }).conversions[0].midAmount, 91);

  const restBacktest = await post('/api/tools/backtest_ohlcv_strategy', {
    data: makeCyclicalOhlcv(40),
    strategy: 'rsi_momentum',
  });
  assert.equal(restBacktest.status, 200);
  assert.equal(((await restBacktest.json()) as { strategy: string }).strategy, 'rsi_momentum');

  // Error statuses
  assert.equal((await post('/api/tools/validate_financial_ids', {})).status, 400);
  assert.equal((await post('/api/tools/missing_tool', {})).status, 404);
  assert.equal(
    (await post('/api/tools/convert_fx_rates', { base: 'USD', date: '2025-01-09' })).status,
    502,
  );
  const badJson = await fetch(url + '/api/tools/model_saas_economics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad json',
  });
  assert.equal(badJson.status, 400);
  assert.equal(
    (await post('/api/tools/backtest_ohlcv_strategy', { data: 'x'.repeat(maxBytes) })).status,
    413,
  );
  assert.equal(charge.mock.callCount(), 0);
});

test('Batch mode writes OUTPUT & dataset BEFORE charging, with zero charge on storage failure', async (t) => {
  t.mock.method(Actor, 'isAtHome', () => true);
  const steps: string[] = [];

  const setVal = t.mock.method(Actor, 'setValue', async (key: string, value: unknown) => {
    assert.equal(key, 'OUTPUT');
    assert.ok(value && typeof value === 'object');
    steps.push('kv_output');
  });
  const pushData = t.mock.method(Actor, 'pushData', async (record: { action: string }) => {
    assert.equal(record.action, 'model_saas_economics');
    steps.push('dataset');
  });
  t.mock.method(Actor, 'charge', async ({ eventName }: { eventName: string }) => {
    steps.push(eventName);
  });

  await execute('model_saas_economics', { startingMrr: 1000, arpu: 50 }, true);
  assert.deepEqual(steps, ['kv_output', 'dataset', 'saas-modeled']);

  // Dataset push failure -> NO charge!
  pushData.mock.mockImplementationOnce(async () => {
    throw new Error('Dataset write failed');
  });
  await assert.rejects(
    execute('model_saas_economics', { startingMrr: 1000, arpu: 50 }, true),
    /Dataset write failed/,
  );
  assert.deepEqual(steps, ['kv_output', 'dataset', 'saas-modeled', 'kv_output']);

  // KV write failure -> NO pushData, NO charge!
  setVal.mock.mockImplementationOnce(async () => {
    throw new Error('KV write failed');
  });
  await assert.rejects(
    execute('model_saas_economics', { startingMrr: 1000, arpu: 50 }, true),
    /KV write failed/,
  );
  assert.deepEqual(steps, ['kv_output', 'dataset', 'saas-modeled', 'kv_output']);
});

test('Additional edge cases: World Bank presets/pagination, OHLCV sorting/errors, SaaS horizons, card networks & invoice tolerances', async () => {
  // World Bank pagination + preset codes
  let pagesFetched = 0;
  const pagedFetch: FetchLike = async (input) => {
    pagesFetched += 1;
    const url = String(input);
    const page = url.includes('page=2') ? 2 : 1;
    return mockJsonResponse(200, [
      { page, pages: 2, total: 2 },
      [
        {
          indicator: { id: 'SL.UEM.TOTL.ZS', value: 'Unemployment' },
          country: { id: 'US', value: 'United States' },
          countryiso3code: 'USA',
          date: page === 1 ? '2022' : '2023',
          value: page === 1 ? 3.6 : 3.7,
        },
      ],
    ]);
  };
  const unemp = await fetchWorldbankMacro(
    schemas.fetch_worldbank_macro.parse({
      indicator: 'UNEMPLOYMENT',
      countries: ['USA'],
      startYear: 2022,
      endYear: 2023,
    }),
    pagedFetch,
  );
  assert.equal(pagesFetched, 2);
  assert.equal(unemp.indicatorCode, 'SL.UEM.TOTL.ZS');
  assert.equal(unemp.countries[0].observations, 2);

  // OHLCV out-of-order sorting, duplicate timestamp & high < low rejection
  const reversed = makeCyclicalOhlcv(30).reverse();
  const sortedRun = backtestOhlcvStrategy(
    schemas.backtest_ohlcv_strategy.parse({ data: reversed, strategy: 'donchian_breakout' }),
  );
  assert.equal(sortedRun.dataset.wasSorted, true);

  const dupBars = makeCyclicalOhlcv(25);
  dupBars[5] = { ...dupBars[4] };
  assert.throws(
    () => backtestOhlcvStrategy(schemas.backtest_ohlcv_strategy.parse({ data: dupBars })),
    /Duplicate OHLCV timestamp/,
  );

  const badHl = makeCyclicalOhlcv(25);
  badHl[2] = { ...badHl[2], high: 90, low: 95 };
  assert.throws(
    () => backtestOhlcvStrategy(schemas.backtest_ohlcv_strategy.parse({ data: badHl })),
    /high < low/,
  );

  // SaaS burning_beyond_horizon & cash_flow_positive & expansion MRR
  const longRunway = modelSaasEconomics(
    schemas.model_saas_economics.parse({
      startingMrr: 0,
      monthlyNewCustomers: 0,
      arpu: 50,
      monthlyChurnPct: 0,
      grossMarginPct: 80,
      cac: 0,
      monthlyFixedCosts: 1000,
      startingCash: 50000,
      months: 12,
    }),
  );
  assert.equal(longRunway.summary.runwayStatus, 'burning_beyond_horizon');
  assert.equal(longRunway.summary.runwayMonths, 50);

  const profitable = modelSaasEconomics(
    schemas.model_saas_economics.parse({
      startingMrr: 20000,
      monthlyNewCustomers: 20,
      arpu: 100,
      monthlyChurnPct: 2,
      grossMarginPct: 85,
      cac: 150,
      monthlyFixedCosts: 5000,
      startingCash: 30000,
      expansionMrrPct: 1,
      monthlyNewCustomerGrowthPct: 5,
    }),
  );
  assert.equal(profitable.summary.runwayStatus, 'cash_flow_positive');
  assert.equal(profitable.summary.runwayMonths, null);
  assert.equal(profitable.summary.breakEvenMonth, 1);

  // Short card masking & Mastercard/Discover networks
  const shortCard = validateCardMasked('1234567890', 0);
  assert.equal(shortCard.valid, false);
  assert.equal(shortCard.masked, '**********');
  assert.equal(shortCard.bin, null);
  assert.equal(shortCard.last4, null);

  const mc = validateCardMasked('5555555555554444', 1);
  assert.equal(mc.valid, true);
  assert.equal(mc.network, 'Mastercard');
  assert.equal(mc.masked, '555555******4444');

  const disc = validateCardMasked('6011111111111117', 2);
  assert.equal(disc.valid, true);
  assert.equal(disc.network, 'Discover');

  // Invoice per-line tax, invoice discount & rounding tolerance
  const invBatch = validateFinancialIds(
    schemas.validate_financial_ids.parse({
      invoices: [
        {
          invoiceId: 'INV-PERLINE',
          lineItems: [
            { description: 'Software', quantity: 3, unitPrice: 33.33, taxRatePct: 20 },
            { description: 'Books', quantity: 2, unitPrice: 10, taxRatePct: 5 },
          ],
          invoiceDiscountAmount: 5,
          claimedSubtotal: 114.99,
          claimedTax: 21.0, // 99.99*0.2=20.00 + 20*0.05=1.00 = 21.00
          claimedTotal: 136.0, // 0.01 diff vs 135.99 -> within default 0.02 tolerance
        },
      ],
    }),
  );
  assert.equal(invBatch.invoices![0].valid, true);
  assert.equal(invBatch.invoices![0].computedSubtotal, 114.99);
  assert.equal(invBatch.invoices![0].computedTax, 21);
});
