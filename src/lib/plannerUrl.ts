import { parseStartupSession, type StartupSession } from "./startupComparison";
import type { PlannerV2 } from "./planner";
import { defaultPlanner, numberError, taxLocations } from "./planner";
import { fieldError } from "./model";
import { loadPlanner, PLANNER_KEY } from "./plannerStorage";

interface FullPlanFormat1 {
  format: 1;
  quickMode?: boolean;
  planner: Record<string, unknown>;
}

interface FullPlanFormat2 {
  format: 2;
  quickMode?: boolean;
  delta?: Record<string, unknown>;
}

type FullPlanPayload = FullPlanFormat1 | FullPlanFormat2;

function parseFullPlanPayload(data: unknown): FullPlanPayload | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;
  if (obj.quickMode !== undefined && typeof obj.quickMode !== "boolean")
    return null;
  if (obj.format === 1) {
    if (
      !obj.planner ||
      typeof obj.planner !== "object" ||
      Array.isArray(obj.planner) ||
      ![2, 3].includes((obj.planner as Record<string, unknown>).version as number)
    )
      return null;
    return {
      format: 1,
      quickMode: obj.quickMode,
      planner: obj.planner as Record<string, unknown>,
    };
  }
  if (obj.format === 2) {
    if (
      obj.delta !== undefined &&
      (!obj.delta || typeof obj.delta !== "object" || Array.isArray(obj.delta))
    )
      return null;
    const delta = obj.delta as Record<string, unknown> | undefined;
    if (delta && (
      (delta.comparison !== undefined && typeof delta.comparison !== "boolean") ||
      (delta.shared !== undefined && (!delta.shared || typeof delta.shared !== "object" || Array.isArray(delta.shared))) ||
      (delta.scenarios !== undefined && (!Array.isArray(delta.scenarios) || delta.scenarios.length > 2 || delta.scenarios.some((scenario) => !scenario || typeof scenario !== "object" || Array.isArray(scenario))))
    )) return null;
    return { format: 2, quickMode: obj.quickMode, delta };
  }
  return null;
}

/**
 * Parses search query parameters from a URL or window.location.search into planner overrides.
 */
export function parsePlannerUrlParams(search: string): {
  mode?: "quick" | "detailed";
  hasCustomParams: boolean;
  valid: boolean;
  applyTo: (base: PlannerV2) => PlannerV2;
} {
  const params = new URLSearchParams(search);
  let mode: "quick" | "detailed" | undefined;
  if (params.get("mode") === "detailed") mode = "detailed";
  else if (params.get("mode") === "quick") mode = "quick";

  const salary = params.get("salary") ?? params.get("base");
  const bonus = params.get("bonus");
  const stock = params.get("stock") ?? params.get("equity");
  const expenses = params.get("expenses") ?? params.get("living_costs");
  const growth = params.get("growth") ?? params.get("raise");
  const location = params.get("location") ?? params.get("city");
  const filing = params.get("filing");
  const spouseSalary =
    params.get("spouse_salary") ?? params.get("spouse_wages");
  const savings = params.get("savings") ?? params.get("invested");
  const years = params.get("years");
  const returns = params.get("returns");
  const inflation = params.get("inflation");
  const matchRate = params.get("match_rate");
  const matchPayPercent = params.get("match_percent");

  const hasParams = Boolean(
    params.get("share") === "1" ||
      salary !== null ||
      bonus !== null ||
      stock !== null ||
      expenses !== null ||
      growth !== null ||
      location !== null ||
      filing !== null ||
      spouseSalary !== null ||
      savings !== null ||
      years !== null ||
      returns !== null ||
      inflation !== null ||
      matchRate !== null ||
      matchPayPercent !== null,
  );

  const taxLocation = taxLocations.find(({ id }) => id === location)?.id;
  const valid = (salary === null || !fieldError(salary, "base")) &&
    (bonus === null || !fieldError(bonus, "bonus")) &&
    (stock === null || !fieldError(stock, "stock")) &&
    (expenses === null || !fieldError(expenses, "monthlyExpenses")) &&
    (growth === null || !fieldError(growth, "growth")) &&
    (spouseSalary === null || !numberError(spouseSalary)) &&
    (savings === null || !fieldError(savings, "starting")) &&
    (years === null || !fieldError(years, "years")) &&
    (returns === null || !fieldError(returns, "returns")) &&
    (inflation === null || !fieldError(inflation, "inflation")) &&
    (matchRate === null || !numberError(matchRate, 0, 100)) &&
    (matchPayPercent === null || !numberError(matchPayPercent, 0, 100)) &&
    (location === null || taxLocation !== undefined) &&
    (filing === null || filing === "single" || filing === "joint") &&
    (params.get("mode") === null || mode !== undefined);

  const applyTo = (planner: PlannerV2): PlannerV2 => {
    if (!hasParams || !valid) return planner;

    const s0 = { ...planner.scenarios[0] };
    const shared = { ...planner.shared };

    if (salary !== null) {
      s0.base = salary;
    }
    if (bonus !== null) {
      s0.bonus = bonus;
    }
    if (stock !== null) {
      s0.stock = stock;
      s0.includeStock = Number(stock) > 0;
      s0.stockMode = "legacy";
    }
    if (growth !== null) {
      s0.growth = growth;
    }
    if (expenses !== null) {
      const cents = Math.round(Number(expenses) * 100);
      const housing = Math.floor(cents * 65 / 100);
      const food = Math.floor(cents * 15 / 100);
      const transportation = Math.floor(cents * 10 / 100);
      const healthcare = Math.floor(cents * 5 / 100);
      s0.expenses = {
        housing: String(housing / 100),
        food: String(food / 100),
        transportation: String(transportation / 100),
        healthcare: String(healthcare / 100),
        other: String((cents - housing - food - transportation - healthcare) / 100),
      };
    }
    if (taxLocation !== undefined) {
      s0.taxProfile = { ...s0.taxProfile, location: taxLocation };
      s0.location = taxLocation;
    }
    if (filing === "single" || filing === "joint") {
      s0.taxProfile = { ...s0.taxProfile, filing };
    }
    if (spouseSalary !== null) {
      s0.taxProfile = { ...s0.taxProfile, spouseWages: spouseSalary };
    }
    if (matchRate !== null) {
      s0.employerMatch = {
        ...s0.employerMatch,
        type: Number(matchRate) > 0 ? "simple" : "none",
        rate: matchRate,
      };
    }
    if (matchPayPercent !== null) {
      s0.employerMatch = {
        ...s0.employerMatch,
        payPercent: matchPayPercent,
      };
    }

    if (savings !== null) {
      shared.starting = savings;
    }
    if (years !== null) {
      shared.years = years;
    }
    if (returns !== null) {
      shared.returns = returns;
    }
    if (inflation !== null) {
      shared.inflation = inflation;
    }

    return {
      ...planner,
      scenarios: [s0, planner.scenarios[1]],
      shared,
    };
  };

  return { mode, hasCustomParams: hasParams, valid, applyTo };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function applyPlannerDelta(delta: unknown): PlannerV2 {
  const result = defaultPlanner();
  if (!isPlainObject(delta)) return result;

  function merge(
    target: Record<string, unknown>,
    source: Record<string, unknown>,
  ) {
    for (const key of Object.keys(source)) {
      if (
        !Object.hasOwn(target, key) ||
        ["__proto__", "prototype", "constructor"].includes(key)
      )
        continue;
      const sVal = source[key];
      const tVal = target[key];
      if (isPlainObject(sVal) && isPlainObject(tVal)) {
        merge(tVal, sVal);
      } else {
        target[key] = sVal;
      }
    }
  }

  if (typeof delta.comparison === "boolean") {
    result.comparison = delta.comparison;
  }
  if (isPlainObject(delta.shared)) {
    merge(result.shared as unknown as Record<string, unknown>, delta.shared);
  }
  if (Array.isArray(delta.scenarios)) {
    if (isPlainObject(delta.scenarios[0])) {
      merge(
        result.scenarios[0] as unknown as Record<string, unknown>,
        delta.scenarios[0],
      );
    }
    if (isPlainObject(delta.scenarios[1])) {
      merge(
        result.scenarios[1] as unknown as Record<string, unknown>,
        delta.scenarios[1],
      );
    }
  }
  return result;
}

/** Full links retain all planner inputs and the selected view. */
export function readFullPlannerLink(
  search: string,
): { state: PlannerV2; quickMode: boolean } | null {
  const params = new URLSearchParams(search);
  const raw = params.get("plan");
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const data = parseFullPlanPayload(parsed);
    if (!data) throw new Error();

    const stateToLoad: PlannerV2 =
      data.format === 1
        ? (data.planner as unknown as PlannerV2)
        : applyPlannerDelta(data.delta);

    const result = loadPlanner({
      getItem: (key) =>
        key === PLANNER_KEY ? JSON.stringify(stateToLoad) : null,
      setItem: () => {},
    });
    if (result.restoreFailed) throw new Error();
    return { state: result.state, quickMode: data.quickMode ?? false };
  } catch {
    throw new Error("This plan link is invalid. Your saved plan was kept.");
  }
}

/** Fragment links contain the complete session and never alter the current address. */
export function sessionShareUrl(
  url: string,
  state: PlannerV2,
  startup: StartupSession,
): string {
  const next = new URL(url);
  next.search = "";
  next.hash = new URLSearchParams({
    plan: JSON.stringify({
      format: 3,
      planner: state,
      startup: parseStartupSession(startup),
    }),
  }).toString();
  return next.toString();
}
export function readSessionLink(
  hash: string,
): { state: PlannerV2; startup: StartupSession } | null {
  const raw = new URLSearchParams(hash.replace(/^#/, "")).get("plan");
  if (raw === null) return null;
  try {
    const data = JSON.parse(raw);
    if (
      !data ||
      data.format !== 3 ||
      !data.planner ||
      typeof data.planner !== "object" ||
      Array.isArray(data.planner) ||
      data.planner.version !== 3 ||
      !data.startup
    )
      throw new Error();
    const result = loadPlanner({
      getItem: (key) =>
        key === PLANNER_KEY ? JSON.stringify(data.planner) : null,
      setItem: () => {},
    });
    if (result.restoreFailed) throw new Error();
    return { state: result.state, startup: parseStartupSession(data.startup) };
  } catch {
    throw new Error("This plan link is invalid. Your saved plan was kept.");
  }
}
export function clearFinancialUrl(url: string): string {
  const next = new URL(url);
  for (const key of [
    "plan",
    "share",
    "mode",
    "salary",
    "base",
    "bonus",
    "stock",
    "equity",
    "expenses",
    "living_costs",
    "growth",
    "raise",
    "location",
    "city",
    "filing",
    "spouse_salary",
    "spouse_wages",
    "savings",
    "invested",
    "years",
    "returns",
    "inflation",
    "match_rate",
    "match_percent",
  ])
    next.searchParams.delete(key);
  if (new URLSearchParams(next.hash.slice(1)).has("plan")) next.hash = "";
  return next.toString();
}
