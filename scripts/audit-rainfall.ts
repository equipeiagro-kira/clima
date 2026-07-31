import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, "public", "data");
const OUTPUT_PATH = path.join(DATA_DIR, "rainfall-audit.json");
const SCALE_PERCENTILES = [2, 25, 50, 75, 98] as const;
const PERIOD_MONTHS = [3, 4, 5, 6, 7, 8, 9] as const;

interface GridPoint {
  id: string;
  latitude: number;
  longitude: number;
}

interface RainfallPoint extends GridPoint {
  sourceLatitude: number;
  sourceLongitude: number;
  accumulatedMm: number;
  monthlyMm: Record<string, number>;
  monthlyStats: Record<
    string,
    {
      accumulatedMm: number;
      dryDays: number;
      validDayCount: number;
      longestDrySpellDays: number;
      longestDrySpellStart: string;
      longestDrySpellEnd: string;
    }
  >;
}

interface RainfallFile {
  year: number;
  period: {
    start: string;
    end: string;
    months: number[];
    dryDayThresholdMm: number;
    isPartial?: boolean;
    monthCoverage?: Record<
      string,
      {
        targetDayCount: number;
        validDayCount: number;
        isPartial: boolean;
        datasets: string[];
        isComparable: boolean;
      }
    >;
  };
  source: {
    dataset: string;
    comparisonGroup?: string;
  };
  quality?: {
    status: "validated" | "provisional";
    isComparable: boolean;
    expectedDayCount: number;
    validDayCount: number;
    missingDates: string[];
    uniqueSourcePointCount: number;
  };
  summary: {
    pointCount: number;
    meanAccumulatedMm: number;
    minimumAccumulatedMm: number;
    maximumAccumulatedMm: number;
  };
  points: RainfallPoint[];
}

function round(value: number, precision = 1) {
  return Number(value.toFixed(precision));
}

function quantile(sortedValues: number[], percentile: number) {
  const index = (sortedValues.length - 1) * (percentile / 100);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const ratio = index - lower;
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * ratio;
}

function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function monthName(month: number) {
  return [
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
  ][month - 1];
}

function scaleStops(values: number[]) {
  const sortedValues = [...values].sort((a, b) => a - b);
  return SCALE_PERCENTILES.map(
    (percentile) => Math.round(quantile(sortedValues, percentile) / 10) * 10,
  ) as [number, number, number, number, number];
}

function comparisonGroup(data: RainfallFile) {
  if (data.source.comparisonGroup) return data.source.comparisonGroup;
  return data.source.dataset === "ECMWF ERA5" ? "era5-025-mar-set" : "mixed-or-alternative";
}

function isFullEra5Year(data: RainfallFile) {
  return (
    comparisonGroup(data) === "era5-025-mar-set" &&
    data.source.dataset === "ECMWF ERA5" &&
    !data.period.isPartial &&
    data.period.start === `${data.year}-03-01` &&
    data.period.end === `${data.year}-09-30`
  );
}

function isEligibleForBaseline(data: RainfallFile, grid: GridPoint[]) {
  const quality = data.quality;
  if (!isFullEra5Year(data)) return false;
  if (
    data.period.dryDayThresholdMm !== 1 ||
    data.period.months.join(",") !== PERIOD_MONTHS.join(",")
  ) {
    return false;
  }
  if (
    quality?.status !== "validated" ||
    !quality.isComparable ||
    quality.expectedDayCount !== 214 ||
    quality.validDayCount !== 214 ||
    quality.missingDates.length > 0 ||
    quality.uniqueSourcePointCount !== grid.length
  ) {
    return false;
  }
  if (data.points.length !== grid.length) return false;

  for (let index = 0; index < grid.length; index += 1) {
    const point = data.points[index];
    const gridPoint = grid[index];
    if (
      !point ||
      point.id !== gridPoint.id ||
      point.latitude !== gridPoint.latitude ||
      point.longitude !== gridPoint.longitude ||
      !Number.isFinite(point.sourceLatitude) ||
      !Number.isFinite(point.sourceLongitude) ||
      !Number.isFinite(point.accumulatedMm) ||
      point.accumulatedMm < 0
    ) {
      return false;
    }

    for (const month of PERIOD_MONTHS) {
      const stats = point.monthlyStats?.[String(month)];
      if (
        !stats ||
        !Number.isFinite(stats.accumulatedMm) ||
        stats.accumulatedMm < 0 ||
        !Number.isFinite(stats.dryDays) ||
        !Number.isFinite(stats.validDayCount) ||
        !Number.isFinite(stats.longestDrySpellDays)
      ) {
        return false;
      }
    }
  }

  for (const month of PERIOD_MONTHS) {
    const coverage = data.period.monthCoverage?.[String(month)];
    const expectedDays = new Date(Date.UTC(data.year, month, 0)).getUTCDate();
    if (
      !coverage ||
      coverage.targetDayCount !== expectedDays ||
      coverage.validDayCount !== expectedDays ||
      coverage.isPartial ||
      !coverage.isComparable ||
      coverage.datasets.length !== 1 ||
      coverage.datasets[0] !== "ECMWF ERA5"
    ) {
      return false;
    }
  }

  return true;
}

async function main() {
  const catalog = JSON.parse(await readFile(path.join(DATA_DIR, "catalog.json"), "utf8")) as {
    availableYears: number[];
  };
  const grid = JSON.parse(await readFile(path.join(DATA_DIR, "roraima-grid.json"), "utf8")) as {
    points: GridPoint[];
  };
  const auditYears = [];
  const comparableValues: number[] = [];
  const comparableMonthlyValues = Object.fromEntries(
    PERIOD_MONTHS.map((month) => [String(month), [] as number[]]),
  );

  for (const year of catalog.availableYears) {
    const filePath = path.join(DATA_DIR, "rainfall", `${year}.json`);
    const data = JSON.parse(await readFile(filePath, "utf8")) as RainfallFile;
    const warnings: string[] = [];
    const values = data.points.map(({ accumulatedMm }) => accumulatedMm).sort((a, b) => a - b);
    const uniqueSources = new Set(
      data.points.map(
        ({ sourceLatitude, sourceLongitude }) => `${sourceLatitude},${sourceLongitude}`,
      ),
    ).size;
    const expectedIds = grid.points.map(({ id }) => id);
    const receivedIds = data.points.map(({ id }) => id);
    const baselineEligible = data.year === year && isEligibleForBaseline(data, grid.points);

    if (data.year !== year) warnings.push("O ano interno diverge do nome do arquivo.");
    if (data.points.length !== grid.points.length) {
      warnings.push(`Há ${data.points.length} pontos; a grade possui ${grid.points.length}.`);
    }
    if (expectedIds.some((id, index) => id !== receivedIds[index])) {
      warnings.push("A ordem ou os IDs dos pontos divergem da grade oficial.");
    }
    if (uniqueSources < data.points.length) {
      warnings.push(
        `${data.points.length} posições de exibição representam apenas ${uniqueSources} células-fonte.`,
      );
    }
    if (data.period.isPartial) {
      warnings.push(
        "O período está incompleto e não deve ser comparado diretamente com anos fechados.",
      );
    }
    if (!isFullEra5Year(data)) {
      warnings.push("Fonte, resolução ou período não pertencem à série histórica ERA5 comparável.");
    } else if (!baselineEligible) {
      warnings.push(
        "O ano ERA5 falhou nos controles de grade, cobertura diária ou estatísticas mensais e foi excluído da escala.",
      );
    }

    const invalidPoint = data.points.find(
      (point) =>
        !Number.isFinite(point.accumulatedMm) ||
        point.accumulatedMm < 0 ||
        !Number.isFinite(point.latitude) ||
        !Number.isFinite(point.longitude),
    );
    if (invalidPoint) warnings.push(`${invalidPoint.id} contém valor numérico inválido.`);

    const south = data.points
      .filter(({ latitude }) => latitude < 1)
      .map(({ accumulatedMm }) => accumulatedMm);
    const center = data.points
      .filter(({ latitude }) => latitude >= 1 && latitude < 3)
      .map(({ accumulatedMm }) => accumulatedMm);
    const north = data.points
      .filter(({ latitude }) => latitude >= 3)
      .map(({ accumulatedMm }) => accumulatedMm);

    if (baselineEligible) {
      comparableValues.push(...values);
      for (const point of data.points) {
        for (const month of PERIOD_MONTHS) {
          const monthStats = point.monthlyStats?.[String(month)];
          if (!monthStats) {
            throw new Error(`${year}/${point.id}: estatística mensal de ${month} ausente.`);
          }
          comparableMonthlyValues[String(month)].push(monthStats.accumulatedMm);
        }
      }
    }

    auditYears.push({
      year,
      dataset: data.source.dataset,
      comparisonGroup: comparisonGroup(data),
      isComparable: baselineEligible,
      pointCount: data.points.length,
      uniqueSourcePointCount: uniqueSources,
      minimumMm: round(values[0]),
      meanMm: round(mean(values)),
      medianMm: round(quantile(values, 50)),
      maximumMm: round(values.at(-1) ?? 0),
      southMeanMm: round(mean(south)),
      centerMeanMm: round(mean(center)),
      northMeanMm: round(mean(north)),
      southMinusNorthMm: round(mean(south) - mean(north)),
      warnings,
    });
  }

  if (comparableValues.length === 0) {
    throw new Error("Nenhum ano ERA5 completo foi encontrado para construir a escala absoluta.");
  }

  const stopsMm = scaleStops(comparableValues);
  const monthlyScales = Object.fromEntries(
    PERIOD_MONTHS.map((month) => {
      const values = comparableMonthlyValues[String(month)];
      if (values.length === 0) {
        throw new Error(`Nenhum valor ERA5 completo foi encontrado para o mês ${month}.`);
      }
      return [
        String(month),
        {
          comparisonGroup: `era5-025-month-${String(month).padStart(2, "0")}`,
          dataset: "ECMWF ERA5",
          period: monthName(month),
          percentiles: SCALE_PERCENTILES,
          stopsMm: scaleStops(values),
          samplePointYears: values.length,
        },
      ];
    }),
  );
  const output = {
    generatedAt: new Date().toISOString(),
    scale: {
      comparisonGroup: "era5-025-mar-set",
      dataset: "ECMWF ERA5",
      period: "1º de março a 30 de setembro",
      percentiles: SCALE_PERCENTILES,
      stopsMm,
      samplePointYears: comparableValues.length,
    },
    monthlyScales,
    years: auditYears,
  };

  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(
    `Auditoria: ${auditYears.length} anos; escala ERA5 ${stopsMm.join(" / ")} mm (${comparableValues.length} pontos-ano).`,
  );
}

await main();
