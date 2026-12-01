import type { ProjectionRow } from "./model";
import type { AssumptionsV2, Benefits, EmployerMatch, RetirementTargets, ScenarioV2 } from "./planner";
import {
  monthIndex,
  monthLabel,
  plannerScenarioErrors,
  plannerSharedErrors,
  totalBudget,
} from "./planner";
import { buildEquity, issuerPrice } from "./equity";
import type { EquityPlan, EquityVest } from "./equity";
import { calculateTaxes } from "./tax";
import type { TaxBreakdown, WorkerTaxInput } from "./tax";
import type { RetirementAccountType } from "./retirement";
import { retirementAccountLabels } from "./retirement";
import { annualAge, annualRetirementLimits, calculateEmployerMatch, definedContributionRoom, employeeDeferralLimit, iraEligibility, matchVestedPercent } from "./retirement";
import { eligibleIraRequests, fundIraRequests } from "./retirementContributions";
import type { IraContributionRequest } from "./retirementContributions";
type RetirementAccountBalances = Record<RetirementAccountType, number>;
interface AccountBalances {
  taxable: number;
  employerStock: number;
  retirement: number;
  hsa: number;
}
interface MonthlyRow {
  month: number;
  date: string;
  role: string;
  employer: string;
  base: number;
  bonus: number;
  spouseCash: number;
  cashGross: number;
  stockGross: number;
  taxes: number;
  cashTaxes: number;
  stockTaxes: number;
  takeHome: number;
  budgetExpenses: number;
  healthPremiums: number;
  healthcareOffset: number;
  expenses: number;
  surplus: number;
  retirementContribution: number;
  roth401kContribution: number;
  traditionalIraContribution: number;
  rothIraContribution: number;
  backdoorRothConversion: number;
  megaBackdoorContribution: number;
  deductibleIraContribution: number;
  unfundedIraContribution: number;
  employerMatch: number;
  vestedEmployerMatch: number;
  forfeitedMatch: number;
  unvestedMatch: number;
  hsaContribution: number;
  stockContribution: number;
  heldContribution: number;
  forfeitedEquity: number;
  investmentGain: number;
  unrealizedGain: number;
  balances: AccountBalances;
  accountBalances: RetirementAccountBalances;
  endingBalance: number;
  vests: EquityVest[];
  event: string;
}
export interface AnnualRow extends ProjectionRow {
  calendarYear: number;
  role: string;
  signOn: number;
  spouseCash: number;
  benefits: number;
  healthPremiums: number;
  healthcareOffset: number;
  budgetExpenses: number;
  heldContribution: number;
  retirementContribution: number;
  roth401kContribution: number;
  traditionalIraContribution: number;
  rothIraContribution: number;
  backdoorRothConversion: number;
  megaBackdoorContribution: number;
  deductibleIraContribution: number;
  unfundedIraContribution: number;
  employerMatch: number;
  vestedEmployerMatch: number;
  forfeitedMatch: number;
  unvestedMatch: number;
  hsaContribution: number;
  forfeitedEquity: number;
  unrealizedGain: number;
  balances: AccountBalances;
  accountBalances: RetirementAccountBalances;
  taxBreakdown: TaxBreakdown;
  months: MonthlyRow[];
}
export interface Projection {
  rows: AnnualRow[];
  months: MonthlyRow[];
  equity: EquityPlan;
  starting: AccountBalances;
  startingAccountBalances: RetirementAccountBalances;
  startingTotal: number;
  warnings: string[];
}
interface CashMonth {
  base: number;
  bonus: number;
  signOn: number;
  spouseCash: number;
  cashGross: number;
  role: string;
  employer: string;
  issuerId: string;
  event: string;
  primary: WorkerTaxInput;
  spouse: WorkerTaxInput;
  health: number;
  retirement: number;
  roth401k: number;
  employerMatch: number;
  match: EmployerMatch;
  spouseMatch: number;
  employerStartMonth: number;
  jobChange: boolean;
  hsa: number;
  traditionalIra: number;
  primaryTraditionalIra: number;
  spouseTraditionalIra: number;
  rothIra: number;
  backdoor: number;
  megaBackdoor: number;
  megaBackdoorInPlan: number;
  megaBackdoorRollover: number;
  deductibleIra: number;
  unfundedIra: number;
}
const sum = (items: number[]) => items.reduce((a, b) => a + b, 0);
const accountTotal = (a: AccountBalances) =>
  a.taxable + a.employerStock + a.retirement + a.hsa;
const accountTypes = Object.keys(retirementAccountLabels) as RetirementAccountType[];
const sumAccountBalances = (accounts: RetirementAccountBalances, includeHsa: boolean) =>
  accountTypes.reduce((total, type) => total + (includeHsa || type !== "hsa" ? accounts[type] : 0), 0);
function monthlyRetirementTarget(target: RetirementTargets, eligiblePay: number) {
  const total = target.workplace401k.mode === "percent"
    ? eligiblePay * Number(target.workplace401k.amount) / 100
    : Number(target.workplace401k.amount) / 12;
  return {
    traditional: total * Number(target.workplace401k.traditionalSharePercent) / 100,
    roth: total * Number(target.workplace401k.rothSharePercent) / 100,
  };
}
function allocateBenefits(
  cash: number,
  b: Benefits,
  used: { retirement: number; traditionalRetirement: number; hsa: number },
  retirementCap: number,
  traditionalDeferralCap: number,
  requiredRothCatchUp: boolean,
  hsaCap: number,
  retirementTargets: { traditional: number; roth: number },
): WorkerTaxInput {
  let remaining = cash;
  const health = Math.min(Number(b.health) / 12, remaining);
  remaining -= health;
  const hsa = Math.min(
    Number(b.hsa) / 12,
    remaining,
    Math.max(0, hsaCap - used.hsa),
  );
  remaining -= hsa;
  used.hsa += hsa;
  const availableRetirement = Math.min(remaining, Math.max(0, retirementCap - used.retirement));
  const requestedRetirement = retirementTargets.traditional + retirementTargets.roth;
  let retirement: number, roth401k: number;
  if (requiredRothCatchUp) {
    retirement = Math.min(retirementTargets.traditional, availableRetirement, Math.max(0, traditionalDeferralCap - used.traditionalRetirement));
    roth401k = Math.min(availableRetirement - retirement, Math.max(0, requestedRetirement - retirement));
  } else {
    retirement = Math.min(retirementTargets.traditional, availableRetirement);
    roth401k = Math.min(retirementTargets.roth, availableRetirement - retirement);
  }
  used.retirement += retirement + roth401k;
  used.traditionalRetirement += retirement;
  return { cash, stock: 0, health, hsa, retirement, roth401k };
}
function combineWorkers(
  months: CashMonth[],
  who: "primary" | "spouse",
  stock = 0,
  deductibleIra = 0,
): WorkerTaxInput {
  return {
    cash: sum(months.map((m) => m[who].cash)),
    stock,
    health: sum(months.map((m) => m[who].health)),
    retirement: sum(months.map((m) => m[who].retirement)),
    roth401k: sum(months.map((m) => m[who].roth401k ?? 0)),
    hsa: sum(months.map((m) => m[who].hsa)),
    deductibleIra,
  };
}

function sumRequest(request: IraContributionRequest): number {
  return request.traditional + request.roth + request.backdoor + request.megaBackdoor;
}
interface ProjectionOptions {
  /** Hypothetical extra after-tax cash at each month-end; not additional wages. */
  additionalMonthlyDeposit?: number;
}
export function projectScenario(s: ScenarioV2, a: AssumptionsV2, options: ProjectionOptions = {}): Projection {
  const extraDeposit = options.additionalMonthlyDeposit ?? 0;
  if (!Number.isFinite(extraDeposit) || extraDeposit < 0 || extraDeposit > 1_000_000)
    throw new RangeError("Extra monthly deposits must be between $0 and $1,000,000.");
  const errors = { ...plannerSharedErrors(a), ...plannerScenarioErrors(s, a) };
  if (Object.keys(errors).length)
    throw new RangeError(Object.values(errors)[0]);
  const startYear = Number(a.startYear),
    years = Number(a.years);
  const equity =
    s.stockMode === "grants"
      ? buildEquity(s, a)
      : { grants: [], vests: [], forfeitures: [], employment: [] };
  const events = [...s.events].sort((x, y) => x.month.localeCompare(y.month));
  const vestsByMonth: EquityVest[][] = Array.from({ length: years * 12 }, () => []);
  for (const vest of equity.vests) vestsByMonth[vest.month].push(vest);
  const forfeituresByMonth = new Map<number, number>();
  for (const forfeiture of equity.forfeitures)
    forfeituresByMonth.set(forfeiture.month, (forfeituresByMonth.get(forfeiture.month) ?? 0) + forfeiture.value);
  const monthlyReturn = Math.expm1(Math.log1p(Number(a.returns) / 100) / 12);
  const startingAccountBalances = Object.fromEntries(accountTypes.map((type) => [type, 0])) as RetirementAccountBalances;
  for (const account of a.startingAccounts) {
    startingAccountBalances[account.type] += Number(account.balance);
  }
  startingAccountBalances["traditional-401k"] += Number(a.startingRetirement) + Number(a.startingSpouseRetirement);
  startingAccountBalances.hsa += Number(a.startingHsa) + Number(a.startingSpouseHsa);
  const starting: AccountBalances = {
    taxable: Number(a.starting),
    employerStock: sum(
      s.issuers.map((i) => Number(i.startingShares) * Number(i.price)),
    ),
    retirement: sumAccountBalances(startingAccountBalances, false),
    hsa: startingAccountBalances.hsa,
  };
  const balances: AccountBalances = { ...starting };
  const accountBalances: RetirementAccountBalances = { ...startingAccountBalances };
  const ownerIraBalances = {
    primary: a.startingAccounts.filter((account) => account.owner === "primary" && ["traditional-ira", "sep-ira", "simple-ira"].includes(account.type)).reduce((total, account) => total + Number(account.balance), 0),
    spouse: a.startingAccounts.filter((account) => account.owner === "spouse" && ["traditional-ira", "sep-ira", "simple-ira"].includes(account.type)).reduce((total, account) => total + Number(account.balance), 0),
  };
  const held = new Map(
    s.issuers.map((i) => [
      i.id,
      { shares: Number(i.startingShares), basis: Number(i.startingBasis) },
    ]),
  );
  const rows: AnnualRow[] = [],
    allMonths: MonthlyRow[] = [],
    warnings = new Set<string>();
  if (s.stockMode === "legacy" && Number(s.stock) > 0)
    warnings.add(
      "Legacy annual stock repeats each December; it is not a grant. Convert explicitly to model vesting.",
    );
  if (
    (s.taxProfile.location === "san-francisco" || s.taxProfile.location === "los-angeles") &&
    s.taxProfile.mode === "calculated"
  )
    warnings.add(
      "California personal-credit phaseout starts are derived from announced 2026 indexing pending the complete published booklet.",
    );
  let role = s.role,
    issuerId = s.employerId,
    annualBase = Number(s.base),
    annualBonus = Number(s.bonus),
    signOnY1 = Math.max(0, Number(s.signOnY1) || 0),
    signOnY2 = Math.max(0, Number(s.signOnY2) || 0),
    growth = Number(s.growth),
    roleStart = 0;
  let activeMatch = s.employerMatch;
  let initialEmployment = true;
  let employerStartMonth = 0;
  let employerMatchBalance = 0;
  let spouseMatchBalance = 0;
  let employerMatchPrincipal = 0;
  let spouseMatchPrincipal = 0;
  let balanceMatch = activeMatch;
  let balanceEmployerStartMonth = employerStartMonth;
  let primaryPriorYearFicaWages = new Map([
    [s.employerId, Number(s.retirementProfiles.primary.priorYearFicaWages)],
  ]);
  let spousePriorYearFicaWages = Number(s.retirementProfiles.spouse.priorYearFicaWages);
  for (let year = 0; year < years; year++) {
    const calendarYear = startYear + year,
      retirementLimits = annualRetirementLimits(calendarYear, Number(a.taxInflation));
    const primaryAge = annualAge(s.retirementProfiles.primary, year),
      spouseAge = annualAge(s.retirementProfiles.spouse, year),
      primaryRetirementCap = employeeDeferralLimit(retirementLimits, primaryAge, s.retirementProfiles.primary.allowsCatchUp === true),
      spouseRetirementCap = employeeDeferralLimit(retirementLimits, spouseAge, s.retirementProfiles.spouse.allowsCatchUp === true),
      primaryHsaCatchUp = primaryAge !== null && primaryAge >= 55 ? retirementLimits.hsaCatchUp : 0,
      spouseHsaCatchUp = spouseAge !== null && spouseAge >= 55 ? retirementLimits.hsaCatchUp : 0,
      // Medicare enrollment is modeled in the year the owner turns 65 and remains active afterward.
      eligibleMonths = (age: number | null, month: string) =>
        age === null || month === "" || age < retirementLimits.medicareAge
          ? 12
          : age > retirementLimits.medicareAge ? 0 : Number(month) - 1,
      primaryHsaMonths = eligibleMonths(primaryAge, s.retirementProfiles.primary.medicareMonth),
      spouseHsaMonths = s.taxProfile.filing === "joint" ? eligibleMonths(spouseAge, s.retirementProfiles.spouse.medicareMonth) : 0,
      baseHsaLimit = s.taxProfile.hsaCoverage === "self" ? retirementLimits.hsaSelf : s.taxProfile.hsaCoverage === "family" ? retirementLimits.hsaFamily : 0,
      primaryHsaCap = (baseHsaLimit + (baseHsaLimit ? primaryHsaCatchUp : 0)) * primaryHsaMonths / 12,
      spouseHsaCap = (baseHsaLimit + (baseHsaLimit ? spouseHsaCatchUp : 0)) * spouseHsaMonths / 12,
      hsaCap = s.taxProfile.hsaCoverage === "family"
        ? baseHsaLimit * Math.max(primaryHsaMonths, spouseHsaMonths) / 12 + primaryHsaCatchUp * primaryHsaMonths / 12 + spouseHsaCatchUp * spouseHsaMonths / 12
        : primaryHsaCap + spouseHsaCap;
    const usedPrimary = { retirement: 0, traditionalRetirement: 0, hsa: 0 },
      usedSpouse = { retirement: 0, traditionalRetirement: 0, hsa: 0 };
    const cashMonths: CashMonth[] = [];
    let accruedBonus = 0;
    const accruedBonusByJob = new Map<number, { issuerId: string; pay: number }>();
    let annualMatchUsed = 0;
    let annualSpouseMatchUsed = 0;
    for (let within = 0; within < 12; within++) {
      const month = year * 12 + within;
      const e = events.find((e) => monthIndex(e.month, startYear) === month);
      if (e) {
        if (e.kind === "job") {
          employerStartMonth = month;
          activeMatch = e.employerMatch ?? activeMatch;
          initialEmployment = false;
          annualMatchUsed = 0;
        }
        role = e.role;
        issuerId = e.issuerId;
        annualBase = Number(e.base);
        annualBonus = Number(e.bonus);
        growth = Number(e.growth);
        roleStart = month;
      }
      const base =
        (annualBase *
          (1 + growth / 100) ** Math.floor((month - roleStart) / 12)) /
        12;
      let monthlySignOn = 0;
      if (initialEmployment && year === 0 && within === 0) {
        monthlySignOn = signOnY1;
      } else if (initialEmployment && year === 1) {
        monthlySignOn = signOnY2 / 12;
      }
      accruedBonus += annualBonus / 12;
      const jobBonus = accruedBonusByJob.get(employerStartMonth) ?? { issuerId, pay: 0 };
      jobBonus.pay += annualBonus / 12;
      accruedBonusByJob.set(employerStartMonth, jobBonus);
      const bonus = (within === 11 ? accruedBonus : 0) + monthlySignOn;
      const spouseCash =
        s.taxProfile.filing === "joint"
          ? (Number(s.taxProfile.spouseWages) *
              (1 + Number(s.taxProfile.spouseGrowth) / 100) ** year) /
            12
          : 0;
      const primaryMedicareActive = within >= primaryHsaMonths;
      const spouseMedicareActive = within >= spouseHsaMonths;
      const primaryTarget = monthlyRetirementTarget(s.retirementTargets.primary, base);
      const spouseTarget = s.taxProfile.filing === "joint"
        ? monthlyRetirementTarget(s.retirementTargets.spouse, spouseCash)
        : { traditional: 0, roth: 0 };
      const primary = allocateBenefits(
        base + bonus,
        s.benefits,
        usedPrimary,
        primaryRetirementCap,
        retirementLimits.employeeDeferral,
        (primaryPriorYearFicaWages.get(issuerId) ?? 0) > retirementLimits.rothCatchUpWageThreshold && primaryAge !== null && primaryAge >= 50,
        primaryMedicareActive ? 0 : s.taxProfile.hsaCoverage === "self"
          ? primaryHsaCap
          : Math.min(primaryHsaCap, Math.max(0, hsaCap - usedSpouse.hsa)),
        primaryTarget,
      );
      const spouse = allocateBenefits(
        spouseCash,
        s.taxProfile.filing === "joint"
          ? s.spouseBenefits
          : { retirement: "0", hsa: "0", health: "0" },
        usedSpouse,
        spouseRetirementCap,
        retirementLimits.employeeDeferral,
        spousePriorYearFicaWages > retirementLimits.rothCatchUpWageThreshold && spouseAge !== null && spouseAge >= 50,
        spouseMedicareActive ? 0 : s.taxProfile.hsaCoverage === "self"
          ? spouseHsaCap
          : Math.min(spouseHsaCap, Math.max(0, hsaCap - usedPrimary.hsa)),
        spouseTarget,
      );
      if (
        primary.health + 0.01 < Number(s.benefits.health) / 12 ||
        primary.hsa + 0.01 < Number(s.benefits.hsa) / 12 ||
        primary.retirement + (primary.roth401k ?? 0) + 0.01 < primaryTarget.traditional + primaryTarget.roth ||
        (s.taxProfile.filing === "joint" && (
          spouse.health + 0.01 < Number(s.spouseBenefits.health) / 12 ||
          spouse.hsa + 0.01 < Number(s.spouseBenefits.hsa) / 12 ||
          spouse.retirement + (spouse.roth401k ?? 0) + 0.01 < spouseTarget.traditional + spouseTarget.roth
        ))
      ) {
        warnings.add("Available pay or contribution limits reduce planned payroll deductions in some months. The projection shows the amounts actually funded.");
      }
      const match = activeMatch;
      const matchAmount = calculateEmployerMatch(match, base, primary.retirement + (primary.roth401k ?? 0), annualMatchUsed);
      const spouseMatch = s.taxProfile.filing === "joint"
        ? calculateEmployerMatch(s.spouseEmployerMatch, spouseCash, spouse.retirement + (spouse.roth401k ?? 0), annualSpouseMatchUsed)
        : 0;
      annualMatchUsed += matchAmount;
      annualSpouseMatchUsed += spouseMatch;
      cashMonths.push({
        base,
        bonus,
        signOn: monthlySignOn,
        spouseCash,
        cashGross: base + bonus + spouseCash,
        role,
        issuerId,
        employer: s.issuers.find((i) => i.id === issuerId)!.name,
        event: e
          ? `${e.kind === "job" ? "Change employer" : "Promotion"}: ${e.role}`
          : "",
        primary,
        spouse,
        health: primary.health + spouse.health,
        retirement: primary.retirement + spouse.retirement,
        roth401k: (primary.roth401k ?? 0) + (spouse.roth401k ?? 0),
        employerMatch: matchAmount,
        spouseMatch,
        match,
        employerStartMonth,
        jobChange: e?.kind === "job",
        hsa: primary.hsa + spouse.hsa,
        traditionalIra: 0,
        primaryTraditionalIra: 0,
        spouseTraditionalIra: 0,
        rothIra: 0,
        backdoor: 0,
        megaBackdoor: 0,
        megaBackdoorInPlan: 0,
        megaBackdoorRollover: 0,
        deductibleIra: 0,
        unfundedIra: 0,
      });
    }
    const vestMonths = vestsByMonth.slice(year * 12, (year + 1) * 12);
    const legacyStock =
      s.stockMode === "legacy" && s.includeStock ? Number(s.stock) : 0;
    if (legacyStock > 0)
      vestMonths[11].push({
        grantId: "legacy",
        grantName: "Legacy annual stock",
        issuerId: s.employerId,
        month: year * 12 + 11,
        shares: 0,
        price: 1,
        value: legacyStock,
        treatment: "sell",
      });
    const annualStock = sum(vestMonths.flat().map((v) => v.value));
    const primary = combineWorkers(cashMonths, "primary"),
      spouse = combineWorkers(cashMonths, "spouse");
    const annualCash = sum(cashMonths.map((m) => m.cashGross));
    const baselineCashTax = calculateTaxes(
      [primary, spouse],
      s.taxProfile,
      calendarYear,
      Number(a.taxInflation),
      s.taxProfile.mode === "manual" ? Number(s.tax) : 0,
    );
    const primaryTaxableCompensation = primary.cash + annualStock - primary.retirement - primary.health - primary.hsa;
    const spouseTaxableCompensation = spouse.cash - spouse.retirement - spouse.health - spouse.hsa;
    const aggregateMagi = primaryTaxableCompensation + spouseTaxableCompensation;
    const primaryEligibility = iraEligibility({
      filing: s.taxProfile.filing,
      modifiedAgi: aggregateMagi,
      ownTaxableCompensation: primaryTaxableCompensation,
      spouseTaxableCompensation,
      age: primaryAge,
      limits: retirementLimits,
      ownWorkplaceCoverage: s.retirementProfiles.primary.workplacePlanCoverage,
      spouseWorkplaceCoverage: s.retirementProfiles.spouse.workplacePlanCoverage,
    });
    const spouseEligibility = iraEligibility({
      filing: s.taxProfile.filing,
      modifiedAgi: aggregateMagi,
      ownTaxableCompensation: spouseTaxableCompensation,
      spouseTaxableCompensation: primaryTaxableCompensation,
      age: spouseAge,
      limits: retirementLimits,
      ownWorkplaceCoverage: s.retirementProfiles.spouse.workplacePlanCoverage,
      spouseWorkplaceCoverage: s.retirementProfiles.primary.workplacePlanCoverage,
    });
    const megaRoomByPlan = (owner: "primary" | "spouse") => {
      const plans = new Map<number, { pay: number; deferrals: number; match: number }>();
      let regularDeferralRoom = retirementLimits.employeeDeferral;
      for (const [within, month] of cashMonths.entries()) {
        const planId = owner === "primary" ? month.employerStartMonth : 0;
        const plan = plans.get(planId) ?? { pay: 0, deferrals: 0, match: 0 };
        const worker = month[owner];
        const regularDeferrals = Math.min(regularDeferralRoom, worker.retirement + (worker.roth401k ?? 0));
        regularDeferralRoom -= regularDeferrals;
        plan.pay += worker.cash - (owner === "primary" && within === 11 ? accruedBonus : 0);
        plan.deferrals += regularDeferrals;
        plan.match += owner === "primary" ? month.employerMatch : month.spouseMatch;
        plans.set(planId, plan);
      }
      if (owner === "primary") {
        for (const [planId, { pay }] of accruedBonusByJob) plans.get(planId)!.pay += pay;
      }
      return new Map([...plans].map(([id, plan]) => [
        id, definedContributionRoom(retirementLimits, plan.pay, plan.deferrals, plan.match),
      ]));
    };
    const primaryMegaRoom = megaRoomByPlan("primary");
    const spouseMegaRoom = megaRoomByPlan("spouse");
    const primaryRequested = eligibleIraRequests(
      s.retirementTargets.primary,
      primaryEligibility,
      ownerIraBalances.primary,
      sum([...primaryMegaRoom.values()]),
    );
    const spouseRequested = s.taxProfile.filing === "joint"
      ? eligibleIraRequests(s.retirementTargets.spouse, spouseEligibility, ownerIraBalances.spouse, sum([...spouseMegaRoom.values()]))
      : { traditional: 0, roth: 0, backdoor: 0, megaBackdoor: 0 };
    // Reserve cash taxes before IRA savings and only the incremental liability on stock.
    let equityTaxReserve = 0;
    if (annualStock > 0) {
      const primaryDeductionCap = Math.min(primaryRequested.traditional, primaryEligibility.deductibleTraditionalLimit);
      const spouseDeductionCap = Math.min(spouseRequested.traditional, spouseEligibility.deductibleTraditionalLimit);
      const tax = (workers: WorkerTaxInput[]) => calculateTaxes(
        workers, s.taxProfile, calendarYear, Number(a.taxInflation), s.taxProfile.mode === "manual" ? Number(s.tax) : 0,
      ).total;
      const cashTaxFloor = primaryDeductionCap + spouseDeductionCap > 0
        ? tax([{ ...primary, deductibleIra: primaryDeductionCap }, { ...spouse, deductibleIra: spouseDeductionCap }])
        : baselineCashTax.total;
      equityTaxReserve = tax([{ ...primary, stock: annualStock }, spouse]) - Math.min(cashTaxFloor, baselineCashTax.total);
    }
    const monthlyRequest = (request: IraContributionRequest): IraContributionRequest => ({
      traditional: request.traditional / 12, roth: request.roth / 12,
      backdoor: request.backdoor / 12, megaBackdoor: request.megaBackdoor / 12,
    });
    const primaryMonthlyRequest = monthlyRequest(primaryRequested);
    const spouseMonthlyRequest = monthlyRequest(spouseRequested);
    const rawTargetTotal = (owner: "primary" | "spouse") => {
      const target = s.retirementTargets[owner];
      return Number(target.traditionalIra) + Number(target.rothIra) + Number(target.backdoorRoth) + Number(target.megaBackdoor);
    };
    let fundingCash = balances.taxable;
    let householdIraRoom = aggregateMagi;
    let primaryDeduction = 0, spouseDeduction = 0;
    cashMonths.forEach((m, within) => {
      const inflation = (1 + Number(a.inflation) / 100) ** year;
      const expenses = totalBudget(s) * inflation - Math.min(Number(s.expenses.healthcare) * inflation, m.health);
      const cashTaxes = annualCash > 0 ? baselineCashTax.total * m.cashGross / annualCash : baselineCashTax.total / 12;
      const equityCash = sum(vestMonths[within].map((v) => {
        const tax = annualStock > 0 ? equityTaxReserve * v.value / annualStock : 0;
        return v.treatment === "sell" ? v.value - tax : -Math.max(0, tax - v.value);
      }));
      fundingCash += Math.max(0, fundingCash) * monthlyReturn + m.cashGross - m.health - m.retirement - m.roth401k - m.hsa - cashTaxes - expenses + equityCash + extraDeposit;
      const payrollRequest = (request: IraContributionRequest, worker: WorkerTaxInput, planRoom: number, otherEmployerPay = 0): IraContributionRequest => {
        const workerTax = m.cashGross > 0 ? cashTaxes * worker.cash / m.cashGross : 0;
        const payrollRoom = Math.max(0, worker.cash - otherEmployerPay - worker.health - worker.retirement - (worker.roth401k ?? 0) - worker.hsa - workerTax);
        return { ...request, megaBackdoor: Math.min(request.megaBackdoor, payrollRoom, planRoom) };
      };
      const primaryPlanRoom = primaryMegaRoom.get(m.employerStartMonth) ?? 0;
      const spousePlanRoom = spouseMegaRoom.get(0) ?? 0;
      const priorJobBonus = within === 11 ? Math.max(0, accruedBonus - (accruedBonusByJob.get(m.employerStartMonth)?.pay ?? 0)) : 0;
      const primaryFunded = fundIraRequests(
        payrollRequest(primaryMonthlyRequest, m.primary, primaryPlanRoom, priorJobBonus),
        fundingCash,
        primaryEligibility.deductibleTraditionalLimit - primaryDeduction,
        householdIraRoom,
      );
      fundingCash -= sumRequest(primaryFunded);
      householdIraRoom -= primaryFunded.traditional + primaryFunded.roth + primaryFunded.backdoor;
      const spouseFunded = fundIraRequests(
        payrollRequest(spouseMonthlyRequest, m.spouse, spousePlanRoom),
        fundingCash,
        spouseEligibility.deductibleTraditionalLimit - spouseDeduction,
        householdIraRoom,
      );
      primaryMegaRoom.set(m.employerStartMonth, primaryPlanRoom - primaryFunded.megaBackdoor);
      spouseMegaRoom.set(0, spousePlanRoom - spouseFunded.megaBackdoor);
      fundingCash -= sumRequest(spouseFunded);
      householdIraRoom -= spouseFunded.traditional + spouseFunded.roth + spouseFunded.backdoor;
      primaryDeduction += primaryFunded.deductibleTraditional;
      spouseDeduction += spouseFunded.deductibleTraditional;
      m.primary.deductibleIra = primaryFunded.deductibleTraditional;
      m.spouse.deductibleIra = spouseFunded.deductibleTraditional;
      m.traditionalIra = primaryFunded.traditional + spouseFunded.traditional;
      m.primaryTraditionalIra = primaryFunded.traditional;
      m.spouseTraditionalIra = spouseFunded.traditional;
      m.rothIra = primaryFunded.roth + spouseFunded.roth + primaryFunded.convertedBackdoor + spouseFunded.convertedBackdoor;
      m.backdoor = primaryFunded.convertedBackdoor + spouseFunded.convertedBackdoor;
      m.megaBackdoor = primaryFunded.convertedMegaBackdoor + spouseFunded.convertedMegaBackdoor;
      m.megaBackdoorInPlan = (s.retirementTargets.primary.megaBackdoorRoute === "in-plan" ? primaryFunded.convertedMegaBackdoor : 0) + (s.retirementTargets.spouse.megaBackdoorRoute === "in-plan" ? spouseFunded.convertedMegaBackdoor : 0);
      m.megaBackdoorRollover = (s.retirementTargets.primary.megaBackdoorRoute === "roth-ira" ? primaryFunded.convertedMegaBackdoor : 0) + (s.retirementTargets.spouse.megaBackdoorRoute === "roth-ira" ? spouseFunded.convertedMegaBackdoor : 0);
      m.deductibleIra = primaryFunded.deductibleTraditional + spouseFunded.deductibleTraditional;
      m.unfundedIra = Math.max(0, rawTargetTotal("primary") / 12 - sumRequest(primaryFunded)) + (s.taxProfile.filing === "joint" ? Math.max(0, rawTargetTotal("spouse") / 12 - sumRequest(spouseFunded)) : 0);
    });
    const primaryWithIra = combineWorkers(cashMonths, "primary", 0, primaryDeduction),
      spouseWithIra = combineWorkers(cashMonths, "spouse", 0, spouseDeduction);
    const cashTax = calculateTaxes(
      [primaryWithIra, spouseWithIra], s.taxProfile, calendarYear,
      Number(a.taxInflation), s.taxProfile.mode === "manual" ? Number(s.tax) : 0,
    );
    const fullTax = calculateTaxes(
      [{ ...primaryWithIra, stock: annualStock }, spouseWithIra],
      s.taxProfile,
      calendarYear,
      Number(a.taxInflation),
      s.taxProfile.mode === "manual" ? Number(s.tax) : 0,
    );
    const incrementalTax = fullTax.total - cashTax.total;
    const yearOpening = accountTotal(balances),
      months: MonthlyRow[] = [];
    for (let within = 0; within < 12; within++) {
      const month = year * 12 + within,
        c = cashMonths[within],
        vests = vestMonths[within];
      const stockGross = sum(vests.map((v) => v.value));
      // Allocate reconciled annual liabilities, not supplemental withholding rates.
      const cashTaxes =
        annualCash > 0
          ? (cashTax.total * c.cashGross) / annualCash
          : cashTax.total / 12;
      const stockTaxes =
        annualStock > 0 ? (incrementalTax * stockGross) / annualStock : 0;
      const takeHome =
        c.cashGross - c.health - c.retirement - c.roth401k - c.hsa - cashTaxes;
      const inflation = (1 + Number(a.inflation) / 100) ** year;
      const budgetExpenses = totalBudget(s) * inflation;
      const healthcareOffset = Math.min(
        Number(s.expenses.healthcare) * inflation,
        c.health,
      );
      const expenses = budgetExpenses - healthcareOffset,
        surplus = takeHome - expenses - c.traditionalIra - c.rothIra - c.megaBackdoor;
      if (c.health > Number(s.expenses.healthcare) * inflation + 0.01)
        warnings.add(
          "Payroll health premiums exceed the healthcare budget; all premiums are still deducted and the post-payroll healthcare expense is floored at zero.",
        );
      let stockContribution = 0,
        heldContribution = 0;
      for (const v of vests) {
        const tax =
          annualStock > 0 ? (incrementalTax * v.value) / annualStock : 0;
        if (v.treatment === "sell") stockContribution += v.value - tax;
        else {
          const cover = Math.max(0, Math.min(v.value, tax));
          const netValue = v.value - cover,
            netShares = v.price > 0 ? netValue / v.price : 0;
          const holding = held.get(v.issuerId)!;
          holding.shares += netShares;
          holding.basis += netValue;
          heldContribution += netValue;
          // Any tax exceeding the vest, or tax credit, is settled through cash reserves.
          stockContribution -= tax - cover;
        }
      }
      let forfeitedMatch = 0;
      if (c.jobChange) {
        const completedYears = Math.max(0, Math.floor((month - balanceEmployerStartMonth) / 12));
        forfeitedMatch = employerMatchBalance * (100 - matchVestedPercent(balanceMatch, completedYears)) / 100;
        accountBalances["traditional-401k"] -= forfeitedMatch;
        employerMatchBalance = 0;
        employerMatchPrincipal = 0;
        balanceMatch = c.match;
        balanceEmployerStartMonth = c.employerStartMonth;
      }
      let investmentGain =
        Math.max(0, balances.taxable) * monthlyReturn +
        balances.retirement * monthlyReturn +
        balances.hsa * monthlyReturn;
      balances.taxable +=
        Math.max(0, balances.taxable) * monthlyReturn +
        surplus +
        stockContribution + extraDeposit;
      if (balances.taxable < -0.01)
        warnings.add("Cash runs short in at least one month. Open Cash Flow to see the monthly balance, including shortages that recover by year-end.");
      for (const type of accountTypes)
        accountBalances[type] *= 1 + monthlyReturn;
      ownerIraBalances.primary *= 1 + monthlyReturn;
      ownerIraBalances.spouse *= 1 + monthlyReturn;
      ownerIraBalances.primary += c.primaryTraditionalIra;
      ownerIraBalances.spouse += c.spouseTraditionalIra;
      accountBalances["traditional-401k"] += c.retirement + c.employerMatch + c.spouseMatch;
      accountBalances["roth-401k"] += c.roth401k + c.megaBackdoorInPlan;
      accountBalances["traditional-ira"] += c.traditionalIra;
      accountBalances["roth-ira"] += c.rothIra + c.megaBackdoorRollover;
      accountBalances.hsa += c.hsa;
      const completedYearsAtMonthEnd = Math.max(
        0,
        Math.floor((month - c.employerStartMonth + 1) / 12),
      );
      const vestedPctAtMonthEnd = matchVestedPercent(
        c.match,
        completedYearsAtMonthEnd,
      );
      const spouseVestedPct = matchVestedPercent(s.spouseEmployerMatch, Math.floor((month + 1) / 12));
      const primaryNewlyVested = (vestedPctAtMonthEnd - matchVestedPercent(
        c.match, Math.floor((month - c.employerStartMonth) / 12),
      )) / 100;
      const spouseNewlyVested = (spouseVestedPct - matchVestedPercent(
        s.spouseEmployerMatch, Math.floor(month / 12),
      )) / 100;
      employerMatchBalance *= 1 + monthlyReturn;
      spouseMatchBalance *= 1 + monthlyReturn;
      investmentGain += (employerMatchBalance - employerMatchPrincipal) * primaryNewlyVested
        + (spouseMatchBalance - spouseMatchPrincipal) * spouseNewlyVested;
      const vestedEmployerMatch = employerMatchPrincipal * primaryNewlyVested + spouseMatchPrincipal * spouseNewlyVested
        + (c.employerMatch * vestedPctAtMonthEnd + c.spouseMatch * spouseVestedPct) / 100;
      employerMatchBalance += c.employerMatch;
      spouseMatchBalance += c.spouseMatch;
      employerMatchPrincipal += c.employerMatch;
      spouseMatchPrincipal += c.spouseMatch;
      const monthlyUnvestedMatch =
        (employerMatchBalance * Math.max(0, 100 - vestedPctAtMonthEnd) + spouseMatchBalance * Math.max(0, 100 - spouseVestedPct)) / 100;
      const ownedAccounts = { ...accountBalances, "traditional-401k": accountBalances["traditional-401k"] - monthlyUnvestedMatch };
      balances.retirement = sumAccountBalances(ownedAccounts, false);
      balances.hsa = accountBalances.hsa;
      balances.employerStock = sum(
        s.issuers.map(
          (i) => held.get(i.id)!.shares * issuerPrice(i, month + 1),
        ),
      );
      const unrealizedGain =
        balances.employerStock - sum([...held.values()].map((h) => h.basis));
      const forfeitedEquity = forfeituresByMonth.get(month) ?? 0;
      const r: MonthlyRow = {
        month,
        date: monthLabel(month, startYear),
        role: c.role,
        employer: c.employer,
        base: c.base,
        bonus: c.bonus,
        spouseCash: c.spouseCash,
        cashGross: c.cashGross,
        stockGross,
        taxes: cashTaxes + stockTaxes,
        cashTaxes,
        stockTaxes,
        takeHome,
        budgetExpenses,
        healthPremiums: c.health,
        healthcareOffset,
        expenses,
        surplus,
        retirementContribution: c.retirement,
        roth401kContribution: c.roth401k,
        traditionalIraContribution: c.traditionalIra,
        rothIraContribution: c.rothIra,
        backdoorRothConversion: c.backdoor,
        megaBackdoorContribution: c.megaBackdoor,
        deductibleIraContribution: c.deductibleIra,
        unfundedIraContribution: c.unfundedIra,
        employerMatch: c.employerMatch + c.spouseMatch,
        vestedEmployerMatch,
        forfeitedMatch,
        unvestedMatch: monthlyUnvestedMatch,
        hsaContribution: c.hsa,
        stockContribution,
        heldContribution,
        forfeitedEquity,
        investmentGain,
        unrealizedGain,
        balances: { ...balances },
        accountBalances: ownedAccounts,
        endingBalance: accountTotal(balances),
        vests,
        event: c.event,
      };
      if (
        Object.values(r).some(
          (v) => typeof v === "number" && !Number.isFinite(v),
        ) ||
        !Object.values(balances).every(Number.isFinite)
      )
        throw new RangeError(
          "Projection exceeded numerical limits. Reduce amounts or growth assumptions.",
        );
      months.push(r);
      allMonths.push(r);
    }
    const last = months[11],
      sumField = (key: keyof MonthlyRow) =>
        sum(months.map((m) => Number(m[key])));
    rows.push({
      year: year + 1,
      calendarYear,
      role: last.role,
      base: sumField("base"),
      bonus: sumField("bonus"),
      signOn: sum(cashMonths.map((month) => month.signOn)),
      spouseCash: sumField("spouseCash"),
      cashGross: annualCash,
      stockGross: annualStock,
      grossIncome: annualCash + annualStock,
      taxes: fullTax.total,
      cashTaxes: cashTax.total,
      stockTaxes: incrementalTax,
      takeHome: sumField("takeHome"),
      expenses: sumField("expenses"),
      surplus: sumField("surplus"),
      stockContribution: sumField("stockContribution"),
      openingBalance: yearOpening,
      investmentGain: sumField("investmentGain"),
      endingBalance: last.endingBalance,
      healthPremiums: sumField("healthPremiums"),
      benefits:
        sumField("healthPremiums") +
        sumField("retirementContribution") +
        sumField("roth401kContribution") +
        sumField("hsaContribution"),
      healthcareOffset: sumField("healthcareOffset"),
      budgetExpenses: sumField("budgetExpenses"),
      heldContribution: sumField("heldContribution"),
      retirementContribution: sumField("retirementContribution"),
      roth401kContribution: sumField("roth401kContribution"),
      traditionalIraContribution: sumField("traditionalIraContribution"),
      rothIraContribution: sumField("rothIraContribution"),
      backdoorRothConversion: sumField("backdoorRothConversion"),
      megaBackdoorContribution: sumField("megaBackdoorContribution"),
      deductibleIraContribution: sumField("deductibleIraContribution"),
      unfundedIraContribution: sumField("unfundedIraContribution"),
      employerMatch: sumField("employerMatch"),
      vestedEmployerMatch: sumField("vestedEmployerMatch"),
      forfeitedMatch: sumField("forfeitedMatch"),
      unvestedMatch: last.unvestedMatch,
      hsaContribution: sumField("hsaContribution"),
      forfeitedEquity: sumField("forfeitedEquity"),
      unrealizedGain: last.unrealizedGain,
      balances: { ...last.balances },
      accountBalances: { ...last.accountBalances },
      taxBreakdown: fullTax,
      months,
    });
    primaryPriorYearFicaWages = new Map();
    const addPrimaryWages = (issuer: string, wages: number) =>
      primaryPriorYearFicaWages.set(issuer, (primaryPriorYearFicaWages.get(issuer) ?? 0) + wages);
    cashMonths.forEach((month, within) =>
      addPrimaryWages(month.issuerId, month.primary.cash - month.primary.health - month.primary.hsa - (within === 11 ? accruedBonus : 0)),
    );
    for (const { issuerId, pay } of accruedBonusByJob.values()) addPrimaryWages(issuerId, pay);
    for (const vest of vestMonths.flat())
      addPrimaryWages(vest.issuerId, vest.value);
    spousePriorYearFicaWages = spouse.cash - spouse.health - spouse.hsa;
  }
  return {
    rows,
    months: allMonths,
    equity,
    starting,
    startingAccountBalances,
    startingTotal: accountTotal(starting),
    warnings: [...warnings],
  };
}
