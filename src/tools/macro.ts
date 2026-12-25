import { InputError, UpstreamError, roundTo, type Args } from '../schemas.js';
import type { FetchLike } from './fx.js';

const WORLDBANK_BASE_URL = 'https://api.worldbank.org/v2';
const FETCH_TIMEOUT_MS = 12_000;
const MAX_PAGES = 5;

export interface IndicatorPreset {
  code: string;
  name: string;
  unitType: 'level' | 'percent';
}

export const INDICATOR_PRESETS: Record<string, IndicatorPreset> = {
  GDP: {
    code: 'NY.GDP.MKTP.CD',
    name: 'GDP (current US$)',
    unitType: 'level',
  },
  GDP_GROWTH: {
    code: 'NY.GDP.MKTP.KD.ZG',
    name: 'GDP growth (annual %)',
    unitType: 'percent',
  },
  CPI_INFLATION: {
    code: 'FP.CPI.TOTL.ZG',
    name: 'Inflation, consumer prices (annual %)',
    unitType: 'percent',
  },
  UNEMPLOYMENT: {
    code: 'SL.UEM.TOTL.ZS',
    name: 'Unemployment, total (% of total labor force)',
    unitType: 'percent',
  },
  POPULATION: {
    code: 'SP.POP.TOTL',
    name: 'Population, total',
    unitType: 'level',
  },
  EXPORTS_PCT_GDP: {
    code: 'NE.EXP.GNFS.ZS',
    name: 'Exports of goods and services (% of GDP)',
    unitType: 'percent',
  },
};

interface RawObservation {
  countryCode: string;
  countryName: string;
  year: number;
  value: number | null;
}

interface SeriesPoint {
  year: number;
  value: number;
  yoyDelta: number | null;
  yoyGrowthPct: number | null;
}

interface CountryMacroResult {
  countryCode: string;
  countryName: string;
  observations: number;
  missingCount: number;
  earliest: { year: number; value: number } | null;
  latest: SeriesPoint | null;
  min: { year: number; value: number } | null;
  max: { year: number; value: number } | null;
  mean: number | null;
  totalChange: number | null;
  totalChangePct: number | null;
  cagrPct: number | null;
  series: SeriesPoint[];
}

function resolveIndicator(indicator: string): {
  requested: string;
  code: string;
  name: string;
  unitType: 'level' | 'percent';
} {
  const upper = indicator.trim().toUpperCase();
  const preset = INDICATOR_PRESETS[upper];
  if (preset) {
    return {
      requested: upper,
      code: preset.code,
      name: preset.name,
      unitType: preset.unitType,
    };
  }
  const byCode = Object.values(INDICATOR_PRESETS).find((p) => p.code.toUpperCase() === upper);
  if (byCode) {
    return {
      requested: indicator.trim(),
      code: byCode.code,
      name: byCode.name,
      unitType: byCode.unitType,
    };
  }
  const inferredUnit: 'level' | 'percent' = /\.(ZG|ZS)$/i.test(indicator.trim())
    ? 'percent'
    : 'level';
  return {
    requested: indicator.trim(),
    code: indicator.trim(),
    name: indicator.trim(),
    unitType: inferredUnit,
  };
}

function summarizeCountrySeries(
  countryCode: string,
  countryName: string,
  rows: RawObservation[],
  unitType: 'level' | 'percent',
): CountryMacroResult {
  const byYear = new Map<number, number | null>();
  for (const r of rows) {
    byYear.set(r.year, r.value);
  }

  let missingCount = 0;
  const nonNull: Array<{ year: number; value: number }> = [];
  for (const year of [...byYear.keys()].sort((a, b) => a - b)) {
    const val = byYear.get(year) ?? null;
    if (val === null || !Number.isFinite(val)) {
      missingCount += 1;
    } else {
      nonNull.push({ year, value: val });
    }
  }

  const series: SeriesPoint[] = nonNull.map((pt, idx) => {
    const prev = idx > 0 ? nonNull[idx - 1] : null;
    const isConsecutive = prev !== null && pt.year === prev.year + 1;
    const yoyDelta = isConsecutive ? roundTo(pt.value - prev.value, 4) : null;
    const yoyGrowthPct =
      isConsecutive && prev.value !== 0
        ? roundTo(((pt.value - prev.value) / Math.abs(prev.value)) * 100, 4)
        : null;
    return {
      year: pt.year,
      value: roundTo(pt.value, 4),
      yoyDelta,
      yoyGrowthPct,
    };
  });

  if (series.length === 0) {
    return {
      countryCode,
      countryName,
      observations: 0,
      missingCount,
      earliest: null,
      latest: null,
      min: null,
      max: null,
      mean: null,
      totalChange: null,
      totalChangePct: null,
      cagrPct: null,
      series: [],
    };
  }

  const earliest = { year: series[0].year, value: series[0].value };
  const latest = series[series.length - 1];
  let minPt = series[0];
  let maxPt = series[0];
  let sum = 0;
  for (const pt of series) {
    sum += pt.value;
    if (pt.value < minPt.value) minPt = pt;
    if (pt.value > maxPt.value) maxPt = pt;
  }
  const mean = roundTo(sum / series.length, 4);
  const totalChange = roundTo(latest.value - earliest.value, 4);
  const totalChangePct =
    earliest.value !== 0
      ? roundTo(((latest.value - earliest.value) / Math.abs(earliest.value)) * 100, 4)
      : null;

  const spanYears = latest.year - earliest.year;
  const cagrPct =
    unitType === 'level' && spanYears > 0 && earliest.value > 0 && latest.value > 0
      ? roundTo((Math.pow(latest.value / earliest.value, 1 / spanYears) - 1) * 100, 4)
      : null;

  return {
    countryCode,
    countryName,
    observations: series.length,
    missingCount,
    earliest,
    latest,
    min: { year: minPt.year, value: minPt.value },
    max: { year: maxPt.year, value: maxPt.value },
    mean,
    totalChange,
    totalChangePct,
    cagrPct,
    series,
  };
}

interface WorldBankMeta {
  page?: number;
  pages?: number;
  total?: number;
  message?: Array<{ id?: string; key?: string; value?: string }>;
}

interface WorldBankRecord {
  indicator?: { id?: string; value?: string };
  country?: { id?: string; value?: string };
  countryiso3code?: string;
  date?: string;
  value?: number | null;
}

async function fetchWorldBankPage(
  countries: string[],
  indicatorCode: string,
  startYear: number,
  endYear: number,
  page: number,
  fetchFn: FetchLike,
): Promise<{ meta: WorldBankMeta; records: WorldBankRecord[] }> {
  const countryList = countries.join(';');
  const url = `${WORLDBANK_BASE_URL}/country/${encodeURIComponent(countryList)}/indicator/${encodeURIComponent(indicatorCode)}?date=${startYear}:${endYear}&format=json&per_page=1000&page=${page}`;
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
    throw new UpstreamError(`World Bank API request failed: ${detail}`);
  }
  if (!response.ok) {
    throw new UpstreamError(`World Bank API returned HTTP ${response.status}`);
  }
  const body = (await response.json()) as unknown;
  if (!Array.isArray(body) || body.length === 0) {
    throw new UpstreamError('World Bank API returned an unexpected payload');
  }
  const meta = (body[0] ?? {}) as WorldBankMeta;
  if (Array.isArray(meta.message) && meta.message.length > 0) {
    const msg = meta.message
      .map((m) => [m.key, m.value].filter(Boolean).join(': '))
      .join('; ');
    throw new InputError(`World Bank rejected query: ${msg || 'Invalid country or indicator'}`);
  }
  const records = Array.isArray(body[1]) ? (body[1] as WorldBankRecord[]) : [];
  return { meta, records };
}

export async function fetchWorldbankMacro(
  args: Args<'fetch_worldbank_macro'>,
  fetchFn: FetchLike = fetch,
) {
  if (args.startYear > args.endYear) {
    throw new InputError('startYear must be less than or equal to endYear');
  }
  if (args.endYear - args.startYear > 65) {
    throw new InputError('Year range cannot exceed 65 years');
  }

  const resolved = resolveIndicator(args.indicator);
  const requestedCountries = [...new Set(args.countries.map((c) => c.toUpperCase()))];

  let indicatorName = resolved.name;
  const grouped = new Map<string, { name: string; rows: RawObservation[] }>();

  if (args.mockSeries) {
    for (const pt of args.mockSeries) {
      const code = pt.country.toUpperCase();
      if (pt.year < args.startYear || pt.year > args.endYear) continue;
      if (requestedCountries.length > 0 && !requestedCountries.includes(code)) continue;
      const entry = grouped.get(code) ?? { name: pt.countryName ?? code, rows: [] };
      if (pt.countryName) entry.name = pt.countryName;
      entry.rows.push({
        countryCode: code,
        countryName: entry.name,
        year: pt.year,
        value: pt.value,
      });
      grouped.set(code, entry);
    }
    if (grouped.size === 0) {
      throw new InputError('No mockSeries records matched the requested countries and year range');
    }
  } else {
    const firstPage = await fetchWorldBankPage(
      requestedCountries,
      resolved.code,
      args.startYear,
      args.endYear,
      1,
      fetchFn,
    );
    const allRecords = [...firstPage.records];
    const totalPages = Math.min(firstPage.meta.pages ?? 1, MAX_PAGES);
    for (let p = 2; p <= totalPages; p += 1) {
      const next = await fetchWorldBankPage(
        requestedCountries,
        resolved.code,
        args.startYear,
        args.endYear,
        p,
        fetchFn,
      );
      allRecords.push(...next.records);
    }

    for (const rec of allRecords) {
      if (rec.indicator?.value && indicatorName === resolved.code) {
        indicatorName = rec.indicator.value;
      }
      const year = Number(rec.date);
      if (!Number.isInteger(year) || year < args.startYear || year > args.endYear) continue;
      const code = (rec.countryiso3code || rec.country?.id || '').toUpperCase();
      if (!code) continue;
      const name = rec.country?.value || code;
      const entry = grouped.get(code) ?? { name, rows: [] };
      entry.rows.push({
        countryCode: code,
        countryName: name,
        year,
        value: typeof rec.value === 'number' && Number.isFinite(rec.value) ? rec.value : null,
      });
      grouped.set(code, entry);
    }

    if (grouped.size === 0) {
      throw new InputError(
        `No World Bank data found for indicator ${resolved.code} and countries ${requestedCountries.join(', ')}`,
      );
    }
  }

  const countries: CountryMacroResult[] = [];
  for (const [code, data] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    countries.push(summarizeCountrySeries(code, data.name, data.rows, resolved.unitType));
  }

  const totalObservations = countries.reduce((sum, c) => sum + c.observations, 0);

  return {
    source: args.mockSeries ? ('mock_series' as const) : ('worldbank_v2' as const),
    indicator: resolved.requested,
    indicatorCode: resolved.code,
    indicatorName,
    unitType: resolved.unitType,
    period: { startYear: args.startYear, endYear: args.endYear },
    countries,
    summary: {
      countryCount: countries.length,
      totalObservations,
      latestValues: Object.fromEntries(
        countries.map((c) => [c.countryCode, c.latest ? { year: c.latest.year, value: c.latest.value } : null]),
      ),
    },
  };
}
