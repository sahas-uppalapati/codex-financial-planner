interface VestingYearSummary {
  year: number;
  percent: number;
  value: number;
}

export function computeVestingSchedule(
  annualRsu: number,
  grantSchedule?: { month: string; percent: string }[],
  totalGrantValue?: number,
): VestingYearSummary[] {
  const total = totalGrantValue && totalGrantValue > 0 ? totalGrantValue : annualRsu * 4;
  if (!grantSchedule || grantSchedule.length === 0) {
    return [1, 2, 3, 4].map((year) => ({
      year,
      percent: 25,
      value: Math.round(total * 0.25),
    }));
  }

  return [1, 2, 3, 4].map((year) => {
    const startMonth = (year - 1) * 12;
    const endMonth = year * 12;
    const percent = grantSchedule.reduce((sum, r) => {
      const m = Number(r.month);
      return m > startMonth && m <= endMonth ? sum + Number(r.percent) : sum;
    }, 0);
    const roundedPct = Math.round(percent * 10) / 10;
    return {
      year,
      percent: roundedPct,
      value: Math.round(total * (roundedPct / 100)),
    };
  });
}
