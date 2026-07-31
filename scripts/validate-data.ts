import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, "public", "data");
const TOLERANCE_MM = 0.15;

interface GridPoint {
  id: string;
  latitude: number;
  longitude: number;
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
        start: string;
        end: string;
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
    segments?: Array<{
      dataset: string;
      start: string;
      end: string;
      dayCount: number;
      spatialResolution: string;
    }>;
  };
  quality?: {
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
    meanDryDaysPerMonth: number;
  };
  points: Array<{
    id: string;
    latitude: number;
    longitude: number;
    sourceLatitude: number;
    sourceLongitude: number;
    accumulatedMm: number;
    dryDays: number;
    averageDryDaysPerMonth: number;
    longestDrySpellDays: number;
    longestDrySpellStart: string;
    longestDrySpellEnd: string;
    longestDrySpellMonth: string;
    monthlyMm: Record<string, number>;
    monthlyStats?: Record<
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
  }>;
}

function round(value: number, precision = 1) {
  return Number(value.toFixed(precision));
}

function dayCount(start: string, end: string) {
  return (
    Math.round(
      (new Date(`${end}T12:00:00Z`).getTime() - new Date(`${start}T12:00:00Z`).getTime()) /
        86_400_000,
    ) + 1
  );
}

function closeEnough(actual: number, expected: number) {
  return Math.abs(actual - expected) <= TOLERANCE_MM;
}

function monthBounds(year: number, month: number, periodEnd: string) {
  const monthText = String(month).padStart(2, "0");
  const start = `${year}-${monthText}-01`;
  const calendarEnd = `${year}-${monthText}-${String(
    new Date(Date.UTC(year, month, 0)).getUTCDate(),
  ).padStart(2, "0")}`;
  return { start, end: periodEnd < calendarEnd ? periodEnd : calendarEnd, calendarEnd };
}

function sameStringKeys(record: Record<string, unknown>, months: number[]) {
  const actual = Object.keys(record).sort((left, right) => Number(left) - Number(right));
  const expected = months.map(String);
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function sameStrings(left: string[], right: string[]) {
  const leftSorted = [...left].sort();
  const rightSorted = [...right].sort();
  return (
    leftSorted.length === rightSorted.length &&
    leftSorted.every((value, index) => value === rightSorted[index])
  );
}

async function main() {
  const allowMissing = process.argv.includes("--allow-missing");
  const catalog = JSON.parse(await readFile(path.join(DATA_DIR, "catalog.json"), "utf8")) as {
    availableYears: number[];
  };
  const grid = JSON.parse(await readFile(path.join(DATA_DIR, "roraima-grid.json"), "utf8")) as {
    points: GridPoint[];
  };
  const failures: string[] = [];
  let validatedYears = 0;

  for (const year of catalog.availableYears) {
    const filePath = path.join(DATA_DIR, "rainfall", `${year}.json`);
    let data: RainfallFile;

    try {
      data = JSON.parse(await readFile(filePath, "utf8")) as RainfallFile;
    } catch {
      if (!allowMissing) failures.push(`${year}: arquivo ausente ou JSON inválido`);
      continue;
    }

    validatedYears += 1;
    const prefix = `${year}`;
    const expectedDays = dayCount(data.period.start, data.period.end);
    const values = data.points.map(({ accumulatedMm }) => accumulatedMm);
    const dryAverages = data.points.map(({ averageDryDaysPerMonth }) => averageDryDaysPerMonth);
    const uniqueSourcePointCount = new Set(
      data.points.map(
        ({ sourceLatitude, sourceLongitude }) => `${sourceLatitude},${sourceLongitude}`,
      ),
    ).size;

    if (data.year !== year) failures.push(`${prefix}: campo year divergente`);
    if (data.period.start !== `${year}-03-01`) {
      failures.push(`${prefix}: início do período deve ser ${year}-03-01`);
    }
    if (!data.period.isPartial && data.period.end !== `${year}-09-30`) {
      failures.push(`${prefix}: ano completo deve terminar em ${year}-09-30`);
    }
    if (data.period.dryDayThresholdMm !== 1) {
      failures.push(`${prefix}: limiar de dia seco deve ser 1 mm`);
    }
    if (
      year < new Date().getUTCFullYear() &&
      !data.period.isPartial &&
      data.source.dataset !== "ECMWF ERA5"
    ) {
      failures.push(`${prefix}: ano fechado não usa a fonte histórica única ECMWF ERA5`);
    }
    if (
      !data.period.isPartial &&
      data.source.comparisonGroup &&
      data.source.comparisonGroup !== "era5-025-mar-set"
    ) {
      failures.push(`${prefix}: grupo de comparação incompatível em ano fechado`);
    }
    if (!data.period.monthCoverage) {
      failures.push(`${prefix}: metadados mensais de cobertura ausentes`);
    } else if (!sameStringKeys(data.period.monthCoverage, data.period.months)) {
      failures.push(`${prefix}: chaves de cobertura mensal divergem dos meses do período`);
    } else {
      for (const month of data.period.months) {
        const key = String(month);
        const coverage = data.period.monthCoverage[key];
        const bounds = monthBounds(year, month, data.period.end);
        const expectedValidDays = dayCount(bounds.start, bounds.end);
        const expectedTargetDays = dayCount(bounds.start, bounds.calendarEnd);
        const overlappingSegments = data.source.segments?.filter(
          (segment) => segment.start <= bounds.end && segment.end >= bounds.start,
        );
        const expectedDatasets =
          overlappingSegments && overlappingSegments.length > 0
            ? [...new Set(overlappingSegments.map(({ dataset }) => dataset))]
            : [data.source.dataset];
        if (
          coverage.start !== bounds.start ||
          coverage.end !== bounds.end ||
          coverage.validDayCount !== expectedValidDays ||
          coverage.targetDayCount !== expectedTargetDays ||
          coverage.isPartial !== (expectedValidDays !== expectedTargetDays)
        ) {
          failures.push(`${prefix}: cobertura mensal divergente em ${key}`);
        }
        if (!sameStrings(coverage.datasets, expectedDatasets)) {
          failures.push(`${prefix}: fontes da cobertura mensal divergem dos segmentos em ${key}`);
        }
        const expectedComparable =
          !coverage.isPartial &&
          expectedDatasets.length === 1 &&
          expectedDatasets[0] === "ECMWF ERA5";
        if (coverage.isComparable !== expectedComparable) {
          failures.push(`${prefix}: comparabilidade mensal divergente em ${key}`);
        }
      }
    }

    if (data.points.length !== grid.points.length) {
      failures.push(`${prefix}: ${data.points.length} pontos, esperado ${grid.points.length}`);
    }
    if (new Set(data.points.map(({ id }) => id)).size !== data.points.length) {
      failures.push(`${prefix}: há IDs de ponto duplicados`);
    }

    data.points.forEach((point, index) => {
      const expectedPoint = grid.points[index];
      if (
        !expectedPoint ||
        point.id !== expectedPoint.id ||
        point.latitude !== expectedPoint.latitude ||
        point.longitude !== expectedPoint.longitude
      ) {
        failures.push(`${prefix}: ${point.id} diverge da posição ${index + 1} da grade`);
        return;
      }

      if (!point.monthlyStats) {
        failures.push(`${prefix}: ${point.id} não possui estatísticas mensais`);
        return;
      }
      if (!sameStringKeys(point.monthlyMm, data.period.months)) {
        failures.push(`${prefix}: ${point.id} possui meses divergentes em monthlyMm`);
      }
      if (!sameStringKeys(point.monthlyStats, data.period.months)) {
        failures.push(`${prefix}: ${point.id} possui meses divergentes em monthlyStats`);
      }

      const monthlyStats = Object.values(point.monthlyStats);
      const numericValues = [
        point.sourceLatitude,
        point.sourceLongitude,
        point.accumulatedMm,
        point.dryDays,
        point.averageDryDaysPerMonth,
        point.longestDrySpellDays,
        ...Object.values(point.monthlyMm),
        ...monthlyStats.flatMap((stats) => [
          stats.accumulatedMm,
          stats.dryDays,
          stats.validDayCount,
          stats.longestDrySpellDays,
        ]),
      ];
      if (numericValues.some((value) => !Number.isFinite(value))) {
        failures.push(`${prefix}: ${point.id} contém número ausente, NaN ou infinito`);
      }
      if (point.accumulatedMm < 0 || Object.values(point.monthlyMm).some((value) => value < 0)) {
        failures.push(`${prefix}: ${point.id} contém precipitação negativa`);
      }

      const monthlyTotal = Object.values(point.monthlyMm).reduce((sum, value) => sum + value, 0);
      if (!closeEnough(monthlyTotal, point.accumulatedMm)) {
        failures.push(
          `${prefix}: ${point.id} soma mensal ${round(monthlyTotal)} mm ≠ acumulado ${point.accumulatedMm} mm`,
        );
      }
      const monthlyDryDays = monthlyStats.reduce((sum, stats) => sum + stats.dryDays, 0);
      if (monthlyDryDays !== point.dryDays) {
        failures.push(
          `${prefix}: ${point.id} soma mensal de dias secos ${monthlyDryDays} ≠ total ${point.dryDays}`,
        );
      }

      for (const month of data.period.months) {
        const key = String(month);
        const stats = point.monthlyStats[key];
        const coverage = data.period.monthCoverage?.[key];
        const bounds = monthBounds(year, month, data.period.end);
        const expectedValidDays = dayCount(bounds.start, bounds.end);

        if (!stats) continue;
        if (!closeEnough(stats.accumulatedMm, point.monthlyMm[key])) {
          failures.push(`${prefix}: ${point.id}/${key} diverge entre monthlyMm e monthlyStats`);
        }
        if (stats.validDayCount !== expectedValidDays) {
          failures.push(`${prefix}: ${point.id}/${key} possui quantidade diária divergente`);
        }
        if (coverage && stats.validDayCount !== coverage.validDayCount) {
          failures.push(`${prefix}: ${point.id}/${key} diverge da cobertura do ano`);
        }
        if (stats.dryDays < 0 || stats.dryDays > stats.validDayCount) {
          failures.push(`${prefix}: ${point.id}/${key} possui dias secos impossíveis`);
        }
        if (stats.longestDrySpellDays < 0 || stats.longestDrySpellDays > stats.dryDays) {
          failures.push(`${prefix}: ${point.id}/${key} possui estiagem mensal impossível`);
        }
        if (stats.longestDrySpellDays === 0) {
          if (stats.longestDrySpellStart || stats.longestDrySpellEnd) {
            failures.push(`${prefix}: ${point.id}/${key} possui datas para estiagem de zero dias`);
          }
          continue;
        }
        if (!stats.longestDrySpellStart || !stats.longestDrySpellEnd) {
          failures.push(`${prefix}: ${point.id}/${key} possui estiagem mensal sem datas`);
          continue;
        }
        if (
          stats.longestDrySpellStart < bounds.start ||
          stats.longestDrySpellEnd > bounds.end ||
          Number(stats.longestDrySpellStart.slice(5, 7)) !== month ||
          Number(stats.longestDrySpellEnd.slice(5, 7)) !== month
        ) {
          failures.push(`${prefix}: ${point.id}/${key} possui estiagem fora do mês`);
        }
        if (
          dayCount(stats.longestDrySpellStart, stats.longestDrySpellEnd) !==
          stats.longestDrySpellDays
        ) {
          failures.push(`${prefix}: ${point.id}/${key} possui duração de estiagem divergente`);
        }
      }
      if (point.dryDays < 0 || point.dryDays > expectedDays) {
        failures.push(`${prefix}: ${point.id} possui quantidade impossível de dias secos`);
      }
      if (
        !closeEnough(point.averageDryDaysPerMonth, round(point.dryDays / data.period.months.length))
      ) {
        failures.push(`${prefix}: ${point.id} média mensal de dias secos divergente`);
      }
      if (point.longestDrySpellDays > point.dryDays) {
        failures.push(`${prefix}: ${point.id} maior estiagem excede o total de dias secos`);
      }
      if (
        point.longestDrySpellDays > 0 &&
        (!point.longestDrySpellStart || !point.longestDrySpellEnd || !point.longestDrySpellMonth)
      ) {
        failures.push(`${prefix}: ${point.id} estiagem sem datas ou mês`);
      }
      if (
        point.longestDrySpellDays > 0 &&
        dayCount(point.longestDrySpellStart, point.longestDrySpellEnd) !== point.longestDrySpellDays
      ) {
        failures.push(`${prefix}: ${point.id} duração da estiagem sazonal divergente`);
      }
    });

    const calculatedMean = round(values.reduce((sum, value) => sum + value, 0) / values.length);
    const calculatedMinimum = round(Math.min(...values));
    const calculatedMaximum = round(Math.max(...values));
    const calculatedDryMean = round(
      dryAverages.reduce((sum, value) => sum + value, 0) / dryAverages.length,
    );

    if (data.summary.pointCount !== data.points.length) {
      failures.push(`${prefix}: pointCount do resumo divergente`);
    }
    if (!closeEnough(data.summary.meanAccumulatedMm, calculatedMean)) {
      failures.push(`${prefix}: média estadual do resumo divergente`);
    }
    if (!closeEnough(data.summary.minimumAccumulatedMm, calculatedMinimum)) {
      failures.push(`${prefix}: mínimo do resumo divergente`);
    }
    if (!closeEnough(data.summary.maximumAccumulatedMm, calculatedMaximum)) {
      failures.push(`${prefix}: máximo do resumo divergente`);
    }
    if (!closeEnough(data.summary.meanDryDaysPerMonth, calculatedDryMean)) {
      failures.push(`${prefix}: média de dias secos do resumo divergente`);
    }

    if (data.quality) {
      if (
        data.quality.expectedDayCount !== expectedDays ||
        data.quality.validDayCount !== expectedDays ||
        data.quality.missingDates.length > 0
      ) {
        failures.push(`${prefix}: metadados de cobertura diária divergentes`);
      }
      if (data.quality.uniqueSourcePointCount !== uniqueSourcePointCount) {
        failures.push(`${prefix}: contagem de células-fonte divergente`);
      }
    }
  }

  if (failures.length > 0) {
    const displayed = failures.slice(0, 80);
    const remainder =
      failures.length > displayed.length
        ? `\n- ... mais ${failures.length - displayed.length} falhas`
        : "";
    throw new Error(`Validação falhou:\n- ${displayed.join("\n- ")}${remainder}`);
  }

  console.log(
    `Dados validados: ${validatedYears} anos × ${grid.points.length} pontos; cobertura, fonte, grade, somas mensais e resumos consistentes.`,
  );
}

await main();
