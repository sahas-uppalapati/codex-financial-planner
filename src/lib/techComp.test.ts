import { templateSchedule } from "../data/vesting";
import { describe, expect, it, vi } from "vitest";
import { computeVestingSchedule } from "./techComp";
import {
  getTechProgressionTimeline,
  buildTechProgressionEvents,
} from "../data/techCompPresets";
import type { CareerEvent } from "./planner";

vi.mock("../data/techPresets.json", async (importOriginal) => {
  const original = await importOriginal<{ default: typeof import("../data/techPresets.json") }>();
  return { default: {
    ...original.default,
    techLevels: { ...original.default.techLevels, google: [
      { id: "l3", level: "Junior", title: "Junior", stage: "entry", experienceYears: 1 },
      { id: "l4", level: "Senior", title: "Senior", stage: "mid", experienceYears: 3 },
      { id: "l5", level: "Lead", title: "Lead", stage: "senior", experienceYears: 6 },
    ] },
  } };
});

vi.mock("../data/presets", async (importOriginal) => {
  const original = await importOriginal<typeof import("../data/presets")>();
  const example = original.compensationPresets[0];
  const presets = [
    { ...example, company: "Google", stage: "entry", scope: "United States", base: 100000, stock: 20000, bonusProjection: 5000, stockKind: "annualized" },
    { ...example, company: "Google", stage: "mid", scope: "United States", base: 150000, stock: 30000, bonusProjection: 10000, stockKind: "annualized" },
  ];
  return { ...original, findCompensationPreset: (company: string, stage: string, scope: string) =>
    presets.find((preset) => preset.company === company && preset.stage === stage && preset.scope === scope),
  };
});

describe("techComp calculations", () => {
  it("computes accurate 4-year vesting schedule for Amazon historical 5/15/40/40", () => {
    const amazonSchedule = templateSchedule("amazon-historical");
    const result = computeVestingSchedule(100000, amazonSchedule, 400000);
    expect(result).toHaveLength(4);
    expect(result[0]).toEqual({ year: 1, percent: 5, value: 20000 });
    expect(result[1]).toEqual({ year: 2, percent: 15, value: 60000 });
    expect(result[2]).toEqual({ year: 3, percent: 40, value: 160000 });
    expect(result[3]).toEqual({ year: 4, percent: 40, value: 160000 });
  });

  it("computes accurate 4-year vesting schedule for Amazon current 5/15/45/35 offer", () => {
    const amazonSchedule = templateSchedule("amazon");
    const result = computeVestingSchedule(27250, amazonSchedule, 109000);
    expect(result).toHaveLength(4);
    expect(result[0]).toEqual({ year: 1, percent: 5, value: 5450 });
    expect(result[1]).toEqual({ year: 2, percent: 15, value: 16350 });
    expect(result[2]).toEqual({ year: 3, percent: 45, value: 49050 });
    expect(result[3]).toEqual({ year: 4, percent: 35, value: 38150 });
  });

  it("computes default even 25% schedule when no grant is provided", () => {
    const result = computeVestingSchedule(100000);
    expect(result[0]).toEqual({ year: 1, percent: 25, value: 100000 });
    expect(result[1]).toEqual({ year: 2, percent: 25, value: 100000 });
    expect(result[2]).toEqual({ year: 3, percent: 25, value: 100000 });
    expect(result[3]).toEqual({ year: 4, percent: 25, value: 100000 });
  });

  describe("career progression & promotion timelines", () => {
    it("builds a timeline and promotion from available compensation, stopping at missing data", () => {
      const steps = getTechProgressionTimeline("google", "l3", "columbus", 2026, 10);
      expect(steps).toHaveLength(2);
      expect(steps[0]).toMatchObject({
        levelId: "l3", monthsFromStart: 0, monthLabel: "2026-01",
        totalComp: 125000, isCurrent: true,
      });
      expect(steps[1]).toMatchObject({
        levelId: "l4", monthsFromStart: 24, monthLabel: "2028-01",
        base: 150000, bonus: 10000, annualRsu: 30000,
        totalComp: 190000, compDelta: 65000, isCurrent: false,
      });
      const events = buildTechProgressionEvents("google", "l3", "columbus", "emp-1", 2026, 10);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        kind: "promotion", month: "2028-01", issuerId: "emp-1",
        base: "150000", bonus: "10000", awardValue: "0", promotionTargetTc: "190000",
        awardTemplate: "google-quarterly", presetProgression: "google",
      });
      expect(getTechProgressionTimeline("google", "l5", "columbus", 2026, 10)).toEqual([]);
      expect(buildTechProgressionEvents("google", "l5", "columbus", "emp-1", 2026, 10)).toEqual([]);
    });

    it("preserves manual career events and truncates on collision", () => {
      const manualEvent: CareerEvent = {
        id: "manual-job",
        kind: "job",
        month: "2027-06",
        issuerId: "other-emp",
        role: "Startup CTO",
        base: "300000",
        bonus: "0",
        growth: "0",
        awardValue: "0",
        awardTemplate: "annual",
        awardTreatment: "sell",
        refresherValue: "0",
        refresherAfter: "12",
        refresherEvery: "12",
        refresherTemplate: "annual",
        refresherTreatment: "sell",
      };

      // A manual event before the first promotion prevents generated events from overriding it.
      const events = buildTechProgressionEvents(
        "google",
        "l3",
        "columbus",
        "emp-google",
        2026,
        10,
        [manualEvent],
      );

      expect(events).toEqual([manualEvent]);
    });
  });
});
