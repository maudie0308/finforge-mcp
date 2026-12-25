import { roundTo, type Args } from '../schemas.js';

interface MonthlyProjectionRow {
  month: number;
  newCustomers: number;
  churnedCustomers: number;
  endingCustomers: number;
  newMrr: number;
  expansionMrr: number;
  churnedMrr: number;
  netNewMrr: number;
  endingMrr: number;
  arr: number;
  grossProfit: number;
  cacSpend: number;
  fixedCosts: number;
  netCashFlow: number;
  endingCash: number;
}

interface SimulationSummary {
  arrMonth12: number | null;
  arrMonth24: number | null;
  mrrMonth12: number | null;
  mrrMonth24: number | null;
  endingMrr: number;
  endingArr: number;
  endingCash: number;
  breakEvenMonth: number | null;
  runwayMonths: number | null;
  runwayStatus: 'depleted' | 'cash_flow_positive' | 'burning_beyond_horizon';
  lowestCashBalance: { month: number; cash: number };
  projection: MonthlyProjectionRow[];
}

function runCohortSimulation(params: {
  startingMrr: number;
  monthlyNewCustomers: number;
  arpu: number;
  monthlyChurnPct: number;
  grossMarginPct: number;
  cac: number;
  monthlyFixedCosts: number;
  startingCash: number;
  months: number;
  monthlyNewCustomerGrowthPct: number;
  expansionMrrPct: number;
}): SimulationSummary {
  const churnRate = params.monthlyChurnPct / 100;
  const grossMargin = params.grossMarginPct / 100;
  const growthRate = params.monthlyNewCustomerGrowthPct / 100;
  const expansionRate = params.expansionMrrPct / 100;

  let prevMrr = params.startingMrr;
  let prevCustomers = params.startingMrr / params.arpu;
  let prevCash = params.startingCash;

  let breakEvenMonth: number | null = null;
  let runwayMonths: number | null = null;
  let lowestCash = params.startingCash;
  let lowestCashMonth = 0;

  const projection: MonthlyProjectionRow[] = [];

  for (let m = 1; m <= params.months; m += 1) {
    const newCustomers = params.monthlyNewCustomers * Math.pow(1 + growthRate, m - 1);
    const churnedCustomers = prevCustomers * churnRate;
    const endingCustomers = Math.max(0, prevCustomers - churnedCustomers + newCustomers);

    const churnedMrr = prevMrr * churnRate;
    const retainedMrr = prevMrr - churnedMrr;
    const expansionMrr = retainedMrr * expansionRate;
    const newMrr = newCustomers * params.arpu;
    const endingMrr = Math.max(0, retainedMrr + expansionMrr + newMrr);
    const netNewMrr = endingMrr - prevMrr;
    const arr = endingMrr * 12;

    const grossProfit = endingMrr * grossMargin;
    const cacSpend = newCustomers * params.cac;
    const netCashFlow = grossProfit - cacSpend - params.monthlyFixedCosts;
    const endingCash = prevCash + netCashFlow;

    if (breakEvenMonth === null && netCashFlow >= 0) {
      breakEvenMonth = m;
    }

    if (runwayMonths === null && endingCash <= 0) {
      if (prevCash <= 0) {
        runwayMonths = m - 1;
      } else {
        const burn = prevCash - endingCash;
        runwayMonths = burn > 0 ? roundTo(m - 1 + prevCash / burn, 1) : m;
      }
    }

    if (endingCash < lowestCash) {
      lowestCash = endingCash;
      lowestCashMonth = m;
    }

    projection.push({
      month: m,
      newCustomers: roundTo(newCustomers, 2),
      churnedCustomers: roundTo(churnedCustomers, 2),
      endingCustomers: roundTo(endingCustomers, 2),
      newMrr: roundTo(newMrr, 2),
      expansionMrr: roundTo(expansionMrr, 2),
      churnedMrr: roundTo(churnedMrr, 2),
      netNewMrr: roundTo(netNewMrr, 2),
      endingMrr: roundTo(endingMrr, 2),
      arr: roundTo(arr, 2),
      grossProfit: roundTo(grossProfit, 2),
      cacSpend: roundTo(cacSpend, 2),
      fixedCosts: roundTo(params.monthlyFixedCosts, 2),
      netCashFlow: roundTo(netCashFlow, 2),
      endingCash: roundTo(endingCash, 2),
    });

    prevMrr = endingMrr;
    prevCustomers = endingCustomers;
    prevCash = endingCash;
  }

  const last = projection[projection.length - 1];
  let runwayStatus: SimulationSummary['runwayStatus'];
  if (runwayMonths !== null) {
    runwayStatus = 'depleted';
  } else if (last.netCashFlow >= 0) {
    runwayStatus = 'cash_flow_positive';
  } else {
    runwayStatus = 'burning_beyond_horizon';
    runwayMonths = roundTo(params.months + last.endingCash / Math.abs(last.netCashFlow), 1);
  }

  return {
    arrMonth12: projection.length >= 12 ? projection[11].arr : null,
    arrMonth24: projection.length >= 24 ? projection[23].arr : null,
    mrrMonth12: projection.length >= 12 ? projection[11].endingMrr : null,
    mrrMonth24: projection.length >= 24 ? projection[23].endingMrr : null,
    endingMrr: last.endingMrr,
    endingArr: last.arr,
    endingCash: last.endingCash,
    breakEvenMonth,
    runwayMonths,
    runwayStatus,
    lowestCashBalance: { month: lowestCashMonth, cash: roundTo(lowestCash, 2) },
    projection,
  };
}

function computeUnitEconomics(arpu: number, grossMarginPct: number, monthlyChurnPct: number, cac: number) {
  const grossMargin = grossMarginPct / 100;
  const churnRate = monthlyChurnPct / 100;
  const monthlyGrossProfitPerCustomer = arpu * grossMargin;
  const avgCustomerLifetimeMonths = churnRate > 0 ? roundTo(1 / churnRate, 2) : null;
  const ltv = churnRate > 0 ? roundTo(monthlyGrossProfitPerCustomer / churnRate, 2) : null;
  const ltvToCacRatio = ltv !== null && cac > 0 ? roundTo(ltv / cac, 2) : null;
  const cacPaybackMonths =
    cac === 0 ? 0 : roundTo(cac / monthlyGrossProfitPerCustomer, 2);

  return {
    monthlyGrossProfitPerCustomer: roundTo(monthlyGrossProfitPerCustomer, 2),
    avgCustomerLifetimeMonths,
    ltv,
    ltvToCacRatio,
    cacPaybackMonths,
  };
}

export function modelSaasEconomics(args: Args<'model_saas_economics'>) {
  const unit = computeUnitEconomics(
    args.arpu,
    args.grossMarginPct,
    args.monthlyChurnPct,
    args.cac,
  );
  const sim = runCohortSimulation(args);
  const churnRate = args.monthlyChurnPct / 100;
  const steadyStateMrr =
    churnRate > 0 && args.monthlyNewCustomerGrowthPct === 0 && args.expansionMrrPct === 0
      ? roundTo((args.monthlyNewCustomers * args.arpu) / churnRate, 2)
      : null;

  const churnScenarios =
    args.monthlyChurnPct === 0
      ? [0, 2, 5]
      : [
          roundTo(Math.max(0.5, args.monthlyChurnPct * 0.75), 2),
          roundTo(args.monthlyChurnPct, 2),
          roundTo(Math.min(50, args.monthlyChurnPct * 1.25), 2),
        ];

  const arpuScenarios = [
    roundTo(args.arpu * 0.85, 2),
    roundTo(args.arpu, 2),
    roundTo(args.arpu * 1.15, 2),
  ];

  const sensitivityMatrix = churnScenarios.map((scenarioChurn) => ({
    monthlyChurnPct: scenarioChurn,
    scenarios: arpuScenarios.map((scenarioArpu) => {
      const u = computeUnitEconomics(scenarioArpu, args.grossMarginPct, scenarioChurn, args.cac);
      const s = runCohortSimulation({
        ...args,
        monthlyChurnPct: scenarioChurn,
        arpu: scenarioArpu,
      });
      return {
        arpu: scenarioArpu,
        ltv: u.ltv,
        ltvToCacRatio: u.ltvToCacRatio,
        cacPaybackMonths: u.cacPaybackMonths,
        arrMonth12: s.arrMonth12,
        arrMonth24: s.arrMonth24,
        endingArr: s.endingArr,
        endingCash: s.endingCash,
        breakEvenMonth: s.breakEvenMonth,
        runwayMonths: s.runwayMonths,
      };
    }),
  }));

  const ltvCacHealth =
    unit.ltvToCacRatio === null
      ? args.cac === 0
        ? 'zero_cac'
        : 'infinite_lifetime'
      : unit.ltvToCacRatio >= 3
        ? 'healthy'
        : unit.ltvToCacRatio >= 1
          ? 'caution'
          : 'unsustainable';

  const paybackHealth =
    unit.cacPaybackMonths <= 12
      ? 'strong'
      : unit.cacPaybackMonths <= 18
        ? 'acceptable'
        : 'slow';

  return {
    source: 'deterministic_saas_model' as const,
    inputs: {
      startingMrr: args.startingMrr,
      monthlyNewCustomers: args.monthlyNewCustomers,
      arpu: args.arpu,
      monthlyChurnPct: args.monthlyChurnPct,
      grossMarginPct: args.grossMarginPct,
      cac: args.cac,
      monthlyFixedCosts: args.monthlyFixedCosts,
      startingCash: args.startingCash,
      months: args.months,
      monthlyNewCustomerGrowthPct: args.monthlyNewCustomerGrowthPct,
      expansionMrrPct: args.expansionMrrPct,
    },
    unitEconomics: {
      ...unit,
      steadyStateMrr,
      ltvCacHealth,
      paybackHealth,
    },
    summary: {
      ltv: unit.ltv,
      ltvToCacRatio: unit.ltvToCacRatio,
      cacPaybackMonths: unit.cacPaybackMonths,
      breakEvenMonth: sim.breakEvenMonth,
      runwayMonths: sim.runwayMonths,
      runwayStatus: sim.runwayStatus,
      mrrMonth12: sim.mrrMonth12,
      arrMonth12: sim.arrMonth12,
      mrrMonth24: sim.mrrMonth24,
      arrMonth24: sim.arrMonth24,
      endingMrr: sim.endingMrr,
      endingArr: sim.endingArr,
      endingCash: sim.endingCash,
      lowestCashBalance: sim.lowestCashBalance,
    },
    sensitivityMatrix,
    monthlyProjection: sim.projection,
  };
}
