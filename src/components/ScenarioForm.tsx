import economicPresets from "../data/economicPresets.json";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { RetirementGuide } from "./RetirementGuide";
import type { Categories, Category } from "../lib/model";
import type { ScenarioV2 as Scenario, AssumptionsV2 } from "../lib/planner";
import {
  immediateEmployerMatch,
  plannerScenarioErrors,
  plannerSharedErrors,
} from "../lib/planner";
import { AutoDetails } from "./EditorFields";
import { TaxEditor, BenefitsEditor } from "./TaxEditor";
import { EquityEditor } from "./EquityEditor";
import { CareerEditor } from "./CareerEditor";
import { categoryKeys, fieldError, monthlyExpenses } from "../lib/model";
import { applyLocation, locationPresets } from "../data/presets";
import { Field } from "./Field";
import { TechEstimatorHero } from "./TechEstimatorHero";

const categoryLabels: Record<Category, string> = {
  housing: "Housing and utilities",
  food: "Food",
  transportation: "Transportation",
  healthcare: "Healthcare",
  other: "Other spending",
};

export interface TotalExpenseDraft {
  value: string;
  expenses: Categories;
  basis: Categories;
}

const decimalAmount = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumSignificantDigits: 17,
});

export function ScenarioForm({
  scenario: s,
  assumptions: a,
  onChange,
  totalExpenseDraft,
  onTotalExpenseChange,
  onAssumptionsChange,
  allowInitialPreset = false,
  showName = false,
  startup = false,
  startupFields,
}: {
  scenario: Scenario;
  assumptions: AssumptionsV2;
  onChange: (s: Scenario) => void;
  totalExpenseDraft?: TotalExpenseDraft;
  onTotalExpenseChange: (draft: TotalExpenseDraft) => void;
  onAssumptionsChange: (a: AssumptionsV2) => void;
  allowInitialPreset?: boolean;
  showName?: boolean;
  startup?: boolean;
  startupFields?: ReactNode;
}) {
  const [showSignOn, setShowSignOn] = useState(false);
  const errors = { ...plannerScenarioErrors(s, a), ...plannerSharedErrors(a) };
  const invalidCategory = categoryKeys.some((key) => !!errors[key]);
  const expenseValue = totalExpenseDraft?.value ??
    (invalidCategory ? "" : decimalAmount.format(monthlyExpenses(s)));
  const expenseDraftError = totalExpenseDraft && fieldError(expenseValue, "monthlyExpenses");
  const location = locationPresets.find((p) => p.id === s.location);
  const quickGrant = s.grants.length === 1 && s.grants[0].employmentId === "initial" &&
    s.grants[0].presetCompensation === "tech-quick" && s.grants[0].units === "dollars"
    ? s.grants[0] : null;
  const hasSignOn =
    !!(errors.signOnY1 || errors.signOnY2) ||
    Number(s.signOnY1) > 0 || Number(s.signOnY2) > 0;

  const set = <K extends keyof Scenario>(key: K, value: Scenario[K]) =>
    onChange({ ...s, [key]: value });

  const shared = <K extends keyof AssumptionsV2>(
    key: K,
    value: AssumptionsV2[K],
  ) => onAssumptionsChange({ ...a, [key]: value });

  function setTotalExpenses(value: string) {
    const basis = totalExpenseDraft?.basis ?? s.expenses;
    if (fieldError(value, "monthlyExpenses")) {
      onTotalExpenseChange({ value, expenses: s.expenses, basis });
      return;
    }
    const total = Number(value);
    const previous = monthlyExpenses({ ...s, expenses: basis });
    const useExistingSplit = previous > 0 &&
      categoryKeys.every((key) => !fieldError(basis[key], "monthlyExpenses"));
    const next = { ...s.expenses };
    let allocated = 0;
    categoryKeys.forEach((key, i) => {
      const share = useExistingSplit ? Number(basis[key]) / previous : 1 / categoryKeys.length;
      const remaining = Math.max(0, total - allocated);
      const amount =
        i === categoryKeys.length - 1
          ? remaining
          : Math.min(remaining, Math.floor(total * share * 100) / 100);
      next[key] = decimalAmount.format(amount);
      allocated += amount;
    });
    onTotalExpenseChange({ value, expenses: next, basis });
  }

  const formRef = useRef<HTMLDivElement>(null);
  const [allExpanded, setAllExpanded] = useState(false);
  useEffect(() => {
    formRef.current
      ?.querySelectorAll<HTMLDetailsElement>("details.advanced-accordion")
      .forEach((section) => {
        const summary = section.querySelector(":scope > summary");
        if (summary)
          summary.toggleAttribute(
            "data-has-errors",
            !!section.querySelector('[aria-invalid="true"], .error'),
          );
      });
  });

  const syncAllExpanded = () => {
    if (!formRef.current) return;
    const accordions = formRef.current.querySelectorAll<HTMLDetailsElement>(
      "details.advanced-accordion",
    );
    setAllExpanded(
      accordions.length > 0 && Array.from(accordions).every((d) => d.open),
    );
  };

  const toggleAllSections = () => {
    if (!formRef.current) return;
    const accordions = formRef.current.querySelectorAll<HTMLDetailsElement>(
      "details.advanced-accordion",
    );
    const anyClosed = Array.from(accordions).some((d) => !d.open);
    accordions.forEach((d) => {
      d.open = anyClosed;
    });
    setAllExpanded(anyClosed);
  };

  return (
    <div className="scenario-form" ref={formRef}>
      {(showName || errors.name) && (
        <div className="field">
          <label htmlFor="scenario-name">Scenario name</label>
          <Input
            id="scenario-name"
            type="text"
            maxLength={100}
            value={s.name}
            onChange={(e) => set("name", e.target.value)}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "name-error" : undefined}
          />
          {errors.name && (
            <p id="name-error" className="error">
              {errors.name}
            </p>
          )}
        </div>
      )}

      <h2 className="input-section-title">Offer</h2>
      <div className="essential-fields">
        <Field
          label="Annual base salary"
          unit="$ / year"
          value={s.base}
          onChange={(base) => set("base", base)}
          error={errors.base}
        />
        {!startup && s.stockMode !== "legacy" && (
          <Field
            label="Annual stock / RSUs"
            unit="$ / year"
            value={quickGrant ? s.stock : s.grants.length === 0 ? "0" : ""}
            onChange={quickGrant ? (stock) => {
              const error = fieldError(stock, "stock");
              onChange({
                ...s,
                stock,
                includeStock: Number(stock) > 0 || s.includeStock,
                grants: [{ ...quickGrant, value: error ? "" : decimalAmount.format(Number(stock) * 4) }],
              });
            } : undefined}
            hint={quickGrant ? undefined : "Add or edit individual awards in Equity."}
            error={quickGrant ? fieldError(s.stock, "stock") || errors["grants.0.value"] : undefined}
          />
        )}
      </div>

      {hasSignOn || showSignOn ? (
        <div className="two-cols">
          <Field
            label="Year 1 sign-on bonus"
            unit="$"
            value={s.signOnY1 ?? "0"}
            onChange={(signOnY1) => set("signOnY1", signOnY1)}
            error={errors.signOnY1}
            hint="Paid in the first projection month at the starting employer."
          />
          <Field
            label="Year 2 sign-on bonus"
            unit="$"
            value={s.signOnY2 ?? "0"}
            onChange={(signOnY2) => set("signOnY2", signOnY2)}
            error={errors.signOnY2}
            hint="Paid monthly in year 2 while you stay with the starting employer."
          />
        </div>
      ) : (
        <div className="sign-on-toggle-row">
          <Button variant="text" size={null}
            type="button"
            className="link-btn sign-on-btn"
            onClick={() => setShowSignOn(true)}
          >
            + Add sign-on bonus
          </Button>
        </div>
      )}

      <div className="two-cols">
        <Field
          label="Yearly bonus"
          unit="$ / year"
          value={s.bonus}
          onChange={(bonus) => set("bonus", bonus)}
          error={errors.bonus}
        />
        <div>
          <Field
            label="Annual salary growth"
            unit="%"
            value={s.growth}
            onChange={(growth) => set("growth", growth)}
            error={errors.growth}
          />
        </div>
      </div>
      {startupFields}
      {!startup && (
        <details className="preset-section">
          <summary>
            Company presets <span className="optional">Optional</span>
          </summary>
          <TechEstimatorHero
            allowInitialPreset={allowInitialPreset}
            scenario={s}
            assumptions={a}
            onScenarioChange={onChange}
            onAssumptionsChange={onAssumptionsChange}
          />
        </details>
      )}

      <h2 className="input-section-title">Living costs</h2>
      <div className="essential-fields">
        <Field
          label="Monthly living expenses"
          unit="$ / month"
          value={expenseValue}
          onChange={setTotalExpenses}
          error={
            expenseDraftError ||
            errors.expenses ||
            (invalidCategory
              ? "Check the expense breakdown below."
              : undefined)
          }
        />
        <div data-shared-input>
          <Field
            label="Current invested savings"
            unit="$"
            value={a.starting}
            onChange={(starting) => shared("starting", starting)}
            error={errors.starting}
          />
        </div>
      </div>

      <div className="projection-length-row">
        <div data-shared-input>
          <Field
            label="Projection length"
            unit="years"
            value={a.years}
            onChange={(years) => shared("years", years)}
            error={errors.years}
            integer
          />
        </div>
        <div className="quick-chip-row" role="group" aria-label="Quick horizon">
          {["5", "10", "15", "20", "30"].map((y) => (
            <button
              key={y}
              type="button"
              className={`chip-btn ${a.years === y ? "active" : ""}`}
              aria-pressed={a.years === y}
              onClick={() => shared("years", y)}
              title={`${y}-year projection`}
            >
              {y}y
            </button>
          ))}
        </div>
      </div>

      {Object.keys(errors).length > 0 && (
        <p className="error advanced-error">
          Check the highlighted inputs.
        </p>
      )}
      {/* 1-Click Expand/Collapse All Accordions */}
      <div className="accordion-toggle-bar">
        <Button variant="text" size={null}
          type="button"
          className="text-button small-text accordion-toggle-btn"
          onClick={toggleAllSections}
        >
          {allExpanded ? "Collapse all sections" : "Expand all sections"}
        </Button>
      </div>

      {/* Progressive Accordion 1: Living costs */}
      <details className="advanced-accordion" onToggle={syncAllExpanded}>
        <summary>
          Living costs{" "}
          <span className="optional">Categories & location budgets</span>
          <span className="section-error">Check inputs</span>
        </summary>
        <div className="details-body">
          <div className="location-picker">
            <div className="field">
              <label htmlFor="budget-location">
                Location budget <span className="unit-label">Optional</span>
              </label>
              <select
                id="budget-location"
                value={s.location}
                onChange={(e) => set("location", e.target.value)}
              >
                <option value="">Choose a location</option>
                {locationPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <Button variant="secondary" size={null}
              type="button"
              className="secondary small"
              disabled={!location}
              onClick={() => {
                if (location) {
                  onChange(applyLocation(s, location, s.taxProfile.filing === "joint"));
                }
              }}
            >
              Apply budget
            </Button>
          </div>
          <AutoDetails hasErrors={invalidCategory}>
            <summary>Expense category breakdown</summary>
            <div className="details-body">
              {categoryKeys.map((k) => (
                <Field
                  key={k}
                  label={categoryLabels[k]}
                  unit="$ / month"
                  value={s.expenses[k]}
                  onChange={(v) => set("expenses", { ...s.expenses, [k]: v })}
                  error={errors[k]}
                />
              ))}
            </div>
          </AutoDetails>
        </div>
      </details>

      {/* Progressive Accordion 2: Retirement & Benefits */}
      <details className="advanced-accordion" onToggle={syncAllExpanded}>
        <summary>
          Retirement & benefits{" "}
          <span className="optional">401(k), Match, HSA, Health</span>
          <span className="section-error">Check inputs</span>
        </summary>
        <div className="details-body">
          {/* 1-Click 401(k) Match Preset Bar */}
          <div className="quick-match-row">
            <span className="quick-match-label">401(k) match:</span>
            <div
              className="pill-selector"
              role="group"
              aria-label="401(k) employer match presets"
            >
              {economicPresets.employerMatches.map(({ rate, payPercent }) => {
                const match = s.employerMatch;
                const noMatch = rate === "0";
                const selected = noMatch
                  ? match.type === "none" || (match.type === "simple" && Number(match.rate) === 0)
                  : match.type === "simple" && Number(match.rate) === Number(rate) &&
                    Number(match.payPercent) === Number(payPercent) && Number(match.cap || 0) === 0;
                return (
                  <button
                    key={rate + ":" + payPercent}
                    type="button"
                    className={selected ? "pill-btn active" : "pill-btn"}
                    aria-pressed={selected}
                    onClick={() => set("employerMatch", immediateEmployerMatch(rate, payPercent))}
                  >
                    {noMatch ? "None (0%)" : rate + "% up to " + payPercent + "%"}
                  </button>
                );
              })}
            </div>
          </div>

          <BenefitsEditor
            s={s}
            a={a}
            onChange={onChange}
            canEstimateSavings={!expenseDraftError && Object.keys(errors).length === 0}
          />
          <RetirementGuide />
        </div>
      </details>

      {/* Progressive Accordion 3: Taxes */}
      <details className="advanced-accordion" onToggle={syncAllExpanded}>
        <summary>
          Taxes{" "}
          <span className="optional">
            Filing status, location, adjustments
          </span>
          <span className="section-error">Check inputs</span>
        </summary>
        <div className="details-body">
          <TaxEditor s={s} a={a} onChange={onChange} />
        </div>
      </details>

      {/* Progressive Accordion 4: Equity Grants & Schedules */}
      <details className="advanced-accordion" onToggle={syncAllExpanded}>
        <summary>
          Equity{" "}
          <span className="optional">Vesting, refreshers, hold vs sell</span>
          <span className="section-error">Check inputs</span>
        </summary>
        <div className="details-body">
          <EquityEditor s={s} a={a} onChange={onChange} />
        </div>
      </details>

      {/* Progressive Accordion 5: Career changes */}
      <details className="advanced-accordion" onToggle={syncAllExpanded}>
        <summary>
          Career changes{" "}
          <span className="optional">Promotions, employer changes</span>
          <span className="section-error">Check inputs</span>
        </summary>
        <div className="details-body">
          <CareerEditor s={s} a={a} onChange={onChange} />
        </div>
      </details>

    </div>
  );
}
