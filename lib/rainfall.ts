import type { RainfallYear } from "@/lib/types";

export const RAINFALL_SCALE = {
  stops: [
    { position: 0, color: "#c83f3f" },
    { position: 0.25, color: "#e8753f" },
    { position: 0.5, color: "#f0c44f" },
    { position: 0.75, color: "#8abf56" },
    { position: 1, color: "#16875d" },
  ],
} as const;

export type RainfallThresholds = [number, number, number, number, number];
export const RAINFALL_DATA_VERSION = "era5-monthly-2026-07-31-v1";

const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

function hexToRgb(hex: string) {
  const value = hex.replace("#", "");
  return {
    red: Number.parseInt(value.slice(0, 2), 16),
    green: Number.parseInt(value.slice(2, 4), 16),
    blue: Number.parseInt(value.slice(4, 6), 16),
  };
}

function rgbToHex(red: number, green: number, blue: number) {
  return `#${[red, green, blue]
    .map((value) => Math.round(value).toString(16).padStart(2, "0"))
    .join("")}`;
}

function quantile(sortedValues: number[], position: number) {
  if (sortedValues.length === 0) return 0;
  const index = (sortedValues.length - 1) * position;
  const lowerIndex = Math.floor(index);
  const upperIndex = Math.ceil(index);
  const ratio = index - lowerIndex;
  return sortedValues[lowerIndex] + (sortedValues[upperIndex] - sortedValues[lowerIndex]) * ratio;
}

export function rainfallThresholds(values: number[]): RainfallThresholds {
  if (values.length === 0) return [0, 1, 2, 3, 4];
  const sortedValues = [...values].sort((a, b) => a - b);
  const thresholds = RAINFALL_SCALE.stops.map(({ position }) =>
    quantile(sortedValues, position),
  ) as RainfallThresholds;

  if (thresholds[4] - thresholds[0] < 0.01) {
    const value = thresholds[2];
    return [value - 2, value - 1, value, value + 1, value + 2];
  }

  return thresholds;
}

export function rainfallRgb(
  value: number,
  thresholds: RainfallThresholds,
): [number, number, number] {
  const stops = RAINFALL_SCALE.stops;
  if (value <= thresholds[0]) {
    const { red, green, blue } = hexToRgb(stops[0].color);
    return [red, green, blue];
  }
  if (value >= thresholds[thresholds.length - 1]) {
    const { red, green, blue } = hexToRgb(stops[stops.length - 1].color);
    return [red, green, blue];
  }

  const upperIndex = thresholds.findIndex((threshold) => value <= threshold);
  const lower = stops[upperIndex - 1];
  const upper = stops[upperIndex];
  const interval = Math.max(thresholds[upperIndex] - thresholds[upperIndex - 1], 0.01);
  const ratio = (value - thresholds[upperIndex - 1]) / interval;
  const lowerRgb = hexToRgb(lower.color);
  const upperRgb = hexToRgb(upper.color);

  return [
    lowerRgb.red + (upperRgb.red - lowerRgb.red) * ratio,
    lowerRgb.green + (upperRgb.green - lowerRgb.green) * ratio,
    lowerRgb.blue + (upperRgb.blue - lowerRgb.blue) * ratio,
  ];
}

export function rainfallColor(value: number, thresholds: RainfallThresholds) {
  return rgbToHex(...rainfallRgb(value, thresholds));
}

function monthLastDay(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function inclusiveDayCount(start: string, end: string) {
  return (
    Math.round(
      (new Date(`${end}T12:00:00Z`).getTime() - new Date(`${start}T12:00:00Z`).getTime()) /
        86_400_000,
    ) + 1
  );
}

function overlaps(startA: string, endA: string, startB: string, endB: string) {
  return startA <= endB && endA >= startB;
}

export function monthName(month: number) {
  return MONTH_NAMES[month - 1] ?? `mês ${month}`;
}

export function selectRainfallPeriod(
  rainfall: RainfallYear,
  selectedMonth: number | null,
): RainfallYear | undefined {
  if (selectedMonth === null) return rainfall;

  const monthKey = String(selectedMonth);
  if (!rainfall.period.months.includes(selectedMonth)) return undefined;
  if (rainfall.points.some((point) => !point.monthlyStats?.[monthKey])) return undefined;

  const month = String(selectedMonth).padStart(2, "0");
  const monthStart = `${rainfall.year}-${month}-01`;
  const expectedMonthEnd = `${rainfall.year}-${month}-${String(
    monthLastDay(rainfall.year, selectedMonth),
  ).padStart(2, "0")}`;
  const coverage = rainfall.period.monthCoverage?.[monthKey];
  const monthEnd =
    coverage?.end ??
    (rainfall.period.end < expectedMonthEnd ? rainfall.period.end : expectedMonthEnd);
  const fullMonth = coverage ? !coverage.isPartial : monthEnd === expectedMonthEnd;
  const relevantSegments = rainfall.source.segments?.filter((segment) =>
    overlaps(segment.start, segment.end, monthStart, monthEnd),
  );
  const datasetNames =
    relevantSegments && relevantSegments.length > 0
      ? [...new Set(relevantSegments.map(({ dataset }) => dataset))]
      : [rainfall.source.dataset];
  const coverageDatasets = coverage?.datasets ?? datasetNames;
  const isEra5Only =
    datasetNames.length === 1 &&
    datasetNames[0] === "ECMWF ERA5" &&
    coverageDatasets.length === 1 &&
    coverageDatasets[0] === "ECMWF ERA5";
  const isComparable = fullMonth && isEra5Only && (coverage?.isComparable ?? true);
  const points = rainfall.points.map((point) => {
    const stats = point.monthlyStats[monthKey];
    return {
      ...point,
      accumulatedMm: stats.accumulatedMm,
      dryDays: stats.dryDays,
      averageDryDaysPerMonth: stats.dryDays,
      longestDrySpellDays: stats.longestDrySpellDays,
      longestDrySpellStart: stats.longestDrySpellStart,
      longestDrySpellEnd: stats.longestDrySpellEnd,
      longestDrySpellMonth: monthName(selectedMonth),
    };
  });
  const totals = points.map(({ accumulatedMm }) => accumulatedMm);
  const dryDays = points.map((point) => point.dryDays);

  return {
    ...rainfall,
    period: {
      ...rainfall.period,
      start: monthStart,
      end: monthEnd,
      months: [selectedMonth],
      isPartial: !fullMonth,
      label: `${monthName(selectedMonth)} de ${rainfall.year}`,
    },
    source: {
      ...rainfall.source,
      dataset: datasetNames.join(" + "),
      spatialResolution:
        relevantSegments?.map(({ spatialResolution }) => spatialResolution).join(" + ") ??
        rainfall.source.spatialResolution,
      comparisonGroup: isComparable
        ? `era5-025-month-${month}`
        : `${rainfall.source.comparisonGroup ?? "rainfall"}-month-${month}`,
      segments: relevantSegments,
      note: isComparable
        ? `Mês completo calculado com ECMWF ERA5: ${monthStart} a ${monthEnd}.`
        : `Mês calculado até ${monthEnd}; recorte parcial ou com fonte operacional recente.`,
    },
    quality: {
      status: isComparable ? "validated" : "provisional",
      isComparable,
      expectedDayCount: coverage?.targetDayCount ?? inclusiveDayCount(monthStart, expectedMonthEnd),
      validDayCount: coverage?.validDayCount ?? inclusiveDayCount(monthStart, monthEnd),
      missingDates: [],
      uniqueSourcePointCount:
        rainfall.quality?.uniqueSourcePointCount ??
        new Set(
          points.map(
            ({ sourceLatitude, sourceLongitude }) => `${sourceLatitude},${sourceLongitude}`,
          ),
        ).size,
      warnings: isComparable
        ? []
        : ["Mês incompleto ou composto por fonte operacional recente; comparação provisória."],
    },
    summary: {
      pointCount: points.length,
      meanAccumulatedMm: Number(
        (totals.reduce((sum, value) => sum + value, 0) / totals.length).toFixed(1),
      ),
      minimumAccumulatedMm: Number(Math.min(...totals).toFixed(1)),
      maximumAccumulatedMm: Number(Math.max(...totals).toFixed(1)),
      meanDryDaysPerMonth: Number(
        (dryDays.reduce((sum, value) => sum + value, 0) / dryDays.length).toFixed(1),
      ),
    },
    points,
  };
}

export async function getRainfallYear(year: number): Promise<RainfallYear> {
  const isCurrentYear = year === new Date().getFullYear();
  const response = await fetch(`/api/rainfall/${year}?v=${RAINFALL_DATA_VERSION}`, {
    cache: isCurrentYear ? "no-store" : "default",
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? `Não foi possível carregar os dados de ${year}.`);
  }

  return response.json() as Promise<RainfallYear>;
}
