import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const GRID_PATH = path.join(ROOT, "public", "data", "roraima-grid.json");
const CATALOG_PATH = path.join(ROOT, "public", "data", "catalog.json");
const OUTPUT_DIR = path.join(ROOT, "public", "data", "rainfall");
const DEFAULT_HOST = "https://archive-api.open-meteo.com";
const PERIOD_MONTHS = [3, 4, 5, 6, 7, 8, 9];
const DRY_DAY_THRESHOLD_MM = 1;

interface GridPoint {
  id: string;
  latitude: number;
  longitude: number;
}

interface OpenMeteoResponse {
  latitude: number;
  longitude: number;
  daily: {
    time: string[];
    precipitation_sum: Array<number | null>;
  };
}

interface ParsedArguments {
  start?: number;
  end?: number;
  force: boolean;
  chunkSize: number;
  concurrency: number;
}

function parseArguments(): ParsedArguments {
  const args = process.argv.slice(2);
  const valueAfter = (flag: string) => {
    const index = args.indexOf(flag);
    return index >= 0 ? Number(args[index + 1]) : undefined;
  };

  return {
    start: valueAfter("--start"),
    end: valueAfter("--end"),
    force: args.includes("--force"),
    chunkSize: valueAfter("--chunk") ?? 25,
    concurrency: valueAfter("--concurrency") ?? 3,
  };
}

function chunk<T>(items: T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, index * size + size),
  );
}

function round(value: number, precision = 1) {
  return Number(value.toFixed(precision));
}

function dateRange(start: string, end: string) {
  const dates: string[] = [];
  const cursor = new Date(`${start}T12:00:00Z`);
  const finalDate = new Date(`${end}T12:00:00Z`);

  while (cursor <= finalDate) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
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

function longestDrySpell(dates: string[], precipitation: number[]) {
  let currentLength = 0;
  let currentStart = "";
  let maximumLength = 0;
  let maximumStart = "";
  let maximumEnd = "";

  precipitation.forEach((amount, index) => {
    if (amount < DRY_DAY_THRESHOLD_MM) {
      if (currentLength === 0) currentStart = dates[index];
      currentLength += 1;

      if (currentLength > maximumLength) {
        maximumLength = currentLength;
        maximumStart = currentStart;
        maximumEnd = dates[index];
      }
      return;
    }

    currentLength = 0;
    currentStart = "";
  });

  const monthCounts = new Map<number, number>();
  if (maximumStart && maximumEnd) {
    const firstIndex = dates.indexOf(maximumStart);
    const lastIndex = dates.indexOf(maximumEnd);

    for (let index = firstIndex; index <= lastIndex; index += 1) {
      const month = Number(dates[index].slice(5, 7));
      monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1);
    }
  }

  const dominantMonth = [...monthCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

  return {
    days: maximumLength,
    start: maximumStart,
    end: maximumEnd,
    month: dominantMonth ? monthName(dominantMonth) : "",
  };
}

function aggregateMonths(dates: string[], amounts: number[], months: number[]) {
  return Object.fromEntries(
    months.map((month) => {
      const monthDates: string[] = [];
      const monthAmounts: number[] = [];

      dates.forEach((date, index) => {
        if (Number(date.slice(5, 7)) !== month) return;
        monthDates.push(date);
        monthAmounts.push(amounts[index]);
      });

      const drySpell = longestDrySpell(monthDates, monthAmounts);
      return [
        String(month),
        {
          accumulatedMm: round(monthAmounts.reduce((sum, amount) => sum + amount, 0)),
          dryDays: monthAmounts.filter((amount) => amount < DRY_DAY_THRESHOLD_MM).length,
          validDayCount: monthDates.length,
          longestDrySpellDays: drySpell.days,
          longestDrySpellStart: drySpell.start,
          longestDrySpellEnd: drySpell.end,
        },
      ];
    }),
  );
}

function aggregatePoint(point: GridPoint, response: OpenMeteoResponse, expectedDates: string[]) {
  if (
    response.daily.time.length !== expectedDates.length ||
    response.daily.time.some((date, index) => date !== expectedDates[index])
  ) {
    throw new Error(
      `${point.id}: sequência diária divergente; recebeu ${response.daily.time.length}, esperado ${expectedDates.length}.`,
    );
  }

  const missingDates = response.daily.time.filter((_, index) => {
    const amount = response.daily.precipitation_sum[index];
    return amount === null || !Number.isFinite(amount) || amount < 0;
  });
  if (missingDates.length > 0) {
    throw new Error(`${point.id}: precipitação ausente ou inválida em ${missingDates.join(", ")}.`);
  }

  const amounts = response.daily.precipitation_sum as number[];
  const dryDays = amounts.filter((amount) => amount < DRY_DAY_THRESHOLD_MM).length;
  const monthlyStats = aggregateMonths(response.daily.time, amounts, PERIOD_MONTHS);
  const monthlyMm = Object.fromEntries(
    Object.entries(monthlyStats).map(([month, stats]) => [month, stats.accumulatedMm]),
  );
  const drySpell = longestDrySpell(response.daily.time, amounts);

  return {
    ...point,
    sourceLatitude: response.latitude,
    sourceLongitude: response.longitude,
    accumulatedMm: round(amounts.reduce((sum, amount) => sum + amount, 0)),
    dryDays,
    averageDryDaysPerMonth: round(dryDays / PERIOD_MONTHS.length),
    longestDrySpellDays: drySpell.days,
    longestDrySpellStart: drySpell.start,
    longestDrySpellEnd: drySpell.end,
    longestDrySpellMonth: drySpell.month,
    monthlyMm,
    monthlyStats,
  };
}

async function fetchWithRetry(url: URL, attempt = 1): Promise<OpenMeteoResponse[]> {
  let response: Response;

  try {
    response = await fetch(url, {
      headers: {
        "User-Agent": "EXAAGRO-Roraima-Rainfall/0.1 (historical climate dashboard)",
      },
      signal: AbortSignal.timeout(35_000),
    });
  } catch (error) {
    if (attempt < 6) {
      const waitMilliseconds = 2 ** attempt * 1000;
      await new Promise((resolve) => setTimeout(resolve, waitMilliseconds));
      return fetchWithRetry(url, attempt + 1);
    }

    throw error;
  }

  if (response.ok) {
    const body = (await response.json()) as OpenMeteoResponse | OpenMeteoResponse[];
    return Array.isArray(body) ? body : [body];
  }

  if ((response.status === 429 || response.status >= 500) && attempt < 6) {
    const waitMilliseconds = 2 ** attempt * 1000;
    await new Promise((resolve) => setTimeout(resolve, waitMilliseconds));
    return fetchWithRetry(url, attempt + 1);
  }

  throw new Error(`Open-Meteo respondeu ${response.status}: ${await response.text()}`);
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
) {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

async function fetchYear(
  year: number,
  points: GridPoint[],
  chunkSize: number,
  concurrency: number,
) {
  const host = process.env.OPEN_METEO_API_HOST ?? DEFAULT_HOST;
  const pointChunks = chunk(points, chunkSize);
  const startDate = `${year}-03-01`;
  const endDate = `${year}-09-30`;
  const expectedDates = dateRange(startDate, endDate);

  const chunkResults = await mapConcurrent(pointChunks, concurrency, async (pointChunk, index) => {
    const url = new URL("/v1/archive", host);
    url.searchParams.set("latitude", pointChunk.map(({ latitude }) => latitude).join(","));
    url.searchParams.set("longitude", pointChunk.map(({ longitude }) => longitude).join(","));
    url.searchParams.set("start_date", startDate);
    url.searchParams.set("end_date", endDate);
    url.searchParams.set("daily", "precipitation_sum");
    url.searchParams.set("timezone", "America/Boa_Vista");
    url.searchParams.set("models", "era5");
    url.searchParams.set("cell_selection", "nearest");
    if (process.env.OPEN_METEO_API_KEY) {
      url.searchParams.set("apikey", process.env.OPEN_METEO_API_KEY);
    }

    const responses = await fetchWithRetry(url);
    if (responses.length !== pointChunk.length) {
      throw new Error(
        `Lote ${index + 1}/${pointChunks.length} de ${year}: ${responses.length} respostas para ${pointChunk.length} pontos.`,
      );
    }

    process.stdout.write(
      `\r${year}: lote ${String(index + 1).padStart(2, "0")}/${pointChunks.length}`,
    );
    return pointChunk.map((point, pointIndex) =>
      aggregatePoint(point, responses[pointIndex], expectedDates),
    );
  });

  process.stdout.write("\n");
  const aggregatedPoints = chunkResults.flat();
  const totals = aggregatedPoints.map(({ accumulatedMm }) => accumulatedMm);
  const dryAverages = aggregatedPoints.map(({ averageDryDaysPerMonth }) => averageDryDaysPerMonth);

  return {
    year,
    period: {
      start: startDate,
      end: endDate,
      months: PERIOD_MONTHS,
      dryDayThresholdMm: DRY_DAY_THRESHOLD_MM,
      monthCoverage: Object.fromEntries(
        PERIOD_MONTHS.map((monthNumber) => {
          const month = String(monthNumber).padStart(2, "0");
          const start = `${year}-${month}-01`;
          const end = `${year}-${month}-${String(
            new Date(Date.UTC(year, Number(month), 0)).getUTCDate(),
          ).padStart(2, "0")}`;
          const validDayCount = dateRange(start, end).length;
          return [
            String(monthNumber),
            {
              start,
              end,
              targetDayCount: validDayCount,
              validDayCount,
              isPartial: false,
              datasets: ["ECMWF ERA5"],
              isComparable: true,
            },
          ];
        }),
      ),
    },
    source: {
      provider: "Open-Meteo Historical Weather API",
      dataset: "ECMWF ERA5",
      spatialResolution: "0,25° (~25–28 km)",
      type: "Reanálise meteorológica",
      url: "https://open-meteo.com/en/docs/historical-weather-api",
      comparisonGroup: "era5-025-mar-set",
      cellSelection: "nearest",
    },
    quality: {
      status: "validated",
      isComparable: true,
      expectedDayCount: expectedDates.length,
      validDayCount: expectedDates.length,
      missingDates: [],
      uniqueSourcePointCount: new Set(
        aggregatedPoints.map(
          ({ sourceLatitude, sourceLongitude }) => `${sourceLatitude},${sourceLongitude}`,
        ),
      ).size,
      warnings: [],
    },
    summary: {
      pointCount: aggregatedPoints.length,
      meanAccumulatedMm: round(totals.reduce((sum, value) => sum + value, 0) / totals.length),
      minimumAccumulatedMm: round(Math.min(...totals)),
      maximumAccumulatedMm: round(Math.max(...totals)),
      meanDryDaysPerMonth: round(
        dryAverages.reduce((sum, value) => sum + value, 0) / dryAverages.length,
      ),
    },
    points: aggregatedPoints,
  };
}

async function main() {
  const args = parseArguments();
  const grid = JSON.parse(await readFile(GRID_PATH, "utf8")) as { points: GridPoint[] };
  const catalog = JSON.parse(await readFile(CATALOG_PATH, "utf8")) as {
    availableYears: number[];
  };
  const years = catalog.availableYears.filter(
    (year) => year >= (args.start ?? year) && year <= (args.end ?? year),
  );

  await mkdir(OUTPUT_DIR, { recursive: true });

  for (const year of years) {
    const destination = path.join(OUTPUT_DIR, `${year}.json`);

    if (!args.force) {
      try {
        await readFile(destination, "utf8");
        console.log(`${year}: arquivo existente, ignorado.`);
        continue;
      } catch {
        // O arquivo ainda não existe.
      }
    }

    const rainfall = await fetchYear(year, grid.points, args.chunkSize, args.concurrency);
    await writeFile(destination, `${JSON.stringify(rainfall)}\n`, "utf8");
    console.log(
      `${year}: ${rainfall.summary.meanAccumulatedMm} mm em média (${rainfall.points.length} pontos).`,
    );
  }
}

await main();
