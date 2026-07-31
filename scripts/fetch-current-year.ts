import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const GRID_PATH = path.join(ROOT, "public", "data", "roraima-grid.json");
const OUTPUT_DIR = path.join(ROOT, "public", "data", "rainfall");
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

function round(value: number, precision = 1) {
  return Number(value.toFixed(precision));
}

function formatIsoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function dateRange(start: string, end: string) {
  const dates: string[] = [];
  const cursor = new Date(`${start}T12:00:00Z`);
  const finalDate = new Date(`${end}T12:00:00Z`);

  while (cursor <= finalDate) {
    dates.push(formatIsoDate(cursor));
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

function chunk<T>(items: T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, index * size + size),
  );
}

async function fetchJson<T>(url: URL, attempt = 1): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, {
      headers: {
        "User-Agent": "EXAAGRO-Roraima-Rainfall/0.3 (ERA5 historical + GFS recent)",
      },
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    if (attempt < 6) {
      await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
      return fetchJson(url, attempt + 1);
    }
    throw error;
  }

  if (response.ok) return response.json() as Promise<T>;

  if ((response.status === 429 || response.status >= 500) && attempt < 6) {
    await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
    return fetchJson(url, attempt + 1);
  }

  throw new Error(`Open-Meteo respondeu ${response.status}: ${await response.text()}`);
}

async function fetchPointSeries(
  points: GridPoint[],
  endpoint: string,
  parameters: Record<string, string>,
  chunkSize = 30,
) {
  const responsesByPoint = new Map<string, OpenMeteoResponse>();
  const chunks = chunk(points, chunkSize);

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
    const pointChunk = chunks[chunkIndex];
    const url = new URL(endpoint);
    url.searchParams.set("latitude", pointChunk.map(({ latitude }) => latitude).join(","));
    url.searchParams.set("longitude", pointChunk.map(({ longitude }) => longitude).join(","));
    for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);

    const body = await fetchJson<OpenMeteoResponse | OpenMeteoResponse[]>(url);
    const responses = Array.isArray(body) ? body : [body];
    if (responses.length !== pointChunk.length) {
      throw new Error(
        `Lote ${chunkIndex + 1}: ${responses.length} respostas para ${pointChunk.length} pontos.`,
      );
    }

    pointChunk.forEach((point, index) => {
      responsesByPoint.set(point.id, responses[index]);
    });
    process.stdout.write(`\r${chunkIndex + 1}/${chunks.length} lotes`);
  }

  process.stdout.write("\n");
  return responsesByPoint;
}

function assertDates(point: GridPoint, response: OpenMeteoResponse | undefined, dates: string[]) {
  if (!response) throw new Error(`${point.id}: resposta ausente.`);
  if (
    response.daily.time.length !== dates.length ||
    response.daily.time.some((date, index) => date !== dates[index])
  ) {
    throw new Error(
      `${point.id}: sequência diária divergente; recebeu ${response.daily.time.length}, esperado ${dates.length}.`,
    );
  }
}

function amountOnDate(response: OpenMeteoResponse | undefined, date: string) {
  if (!response) return undefined;
  const index = response.daily.time.indexOf(date);
  const amount = index >= 0 ? response.daily.precipitation_sum[index] : undefined;
  return amount !== null && Number.isFinite(amount) && Number(amount) >= 0
    ? Number(amount)
    : undefined;
}

async function main() {
  const grid = JSON.parse(await readFile(GRID_PATH, "utf8")) as { points: GridPoint[] };
  const now = new Date();
  const year = now.getUTCFullYear();
  const yesterday = new Date(now);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const septemberEnd = new Date(`${year}-09-30T12:00:00Z`);
  const endDate = formatIsoDate(yesterday < septemberEnd ? yesterday : septemberEnd);
  const startDate = `${year}-03-01`;

  if (endDate < startDate) {
    throw new Error(`O período de março de ${year} ainda não começou.`);
  }

  const dates = dateRange(startDate, endDate);
  console.log(`ERA5: consultando ${startDate} a ${endDate}`);
  const era5 = await fetchPointSeries(
    grid.points,
    "https://archive-api.open-meteo.com/v1/archive",
    {
      start_date: startDate,
      end_date: endDate,
      daily: "precipitation_sum",
      timezone: "America/Boa_Vista",
      models: "era5",
      cell_selection: "nearest",
    },
  );

  for (const point of grid.points) assertDates(point, era5.get(point.id), dates);

  const missingDates = dates.filter((date) => {
    const missingCount = grid.points.filter(
      (point) => amountOnDate(era5.get(point.id), date) === undefined,
    ).length;
    if (missingCount !== 0 && missingCount !== grid.points.length) {
      throw new Error(
        `${date}: cobertura ERA5 parcial (${grid.points.length - missingCount}/${grid.points.length}); processamento interrompido.`,
      );
    }
    return missingCount === grid.points.length;
  });

  const firstMissingIndex = missingDates.length ? dates.indexOf(missingDates[0]) : -1;
  if (
    firstMissingIndex >= 0 &&
    dates.slice(firstMissingIndex).some((date) => !missingDates.includes(date))
  ) {
    throw new Error("ERA5 contém uma lacuna interna; o GFS só pode completar a cauda recente.");
  }

  let gfs = new Map<string, OpenMeteoResponse>();
  if (missingDates.length > 0) {
    const earliestMissing = new Date(`${missingDates[0]}T12:00:00Z`);
    const pastDays = Math.ceil((now.getTime() - earliestMissing.getTime()) / 86_400_000) + 1;
    if (pastDays > 92) {
      throw new Error(
        `A lacuna ERA5 começa em ${missingDates[0]} e ultrapassa o limite recente do GFS.`,
      );
    }

    console.log(`NOAA GFS: completando ${missingDates.join(", ")}`);
    gfs = await fetchPointSeries(
      grid.points,
      "https://api.open-meteo.com/v1/gfs",
      {
        daily: "precipitation_sum",
        timezone: "America/Boa_Vista",
        past_days: String(pastDays),
        forecast_days: "0",
        models: "gfs_seamless",
        cell_selection: "nearest",
      },
      40,
    );

    for (const point of grid.points) {
      for (const date of missingDates) {
        if (amountOnDate(gfs.get(point.id), date) === undefined) {
          throw new Error(`${point.id}: GFS ausente ou inválido em ${date}.`);
        }
      }
    }
  } else {
    console.log("ERA5 cobre todas as datas solicitadas.");
  }

  const coveredMonths = [...new Set(dates.map((date) => Number(date.slice(5, 7))))];
  const aggregatedPoints = grid.points.map((point) => {
    const era5Response = era5.get(point.id);
    if (!era5Response) throw new Error(`${point.id}: ERA5 ausente.`);

    const amounts = dates.map((date) => {
      const era5Amount = amountOnDate(era5Response, date);
      if (era5Amount !== undefined) return era5Amount;
      const gfsAmount = amountOnDate(gfs.get(point.id), date);
      if (gfsAmount !== undefined) return gfsAmount;
      throw new Error(`${point.id}: sem precipitação válida em ${date}.`);
    });
    const dryDays = amounts.filter((amount) => amount < DRY_DAY_THRESHOLD_MM).length;
    const drySpell = longestDrySpell(dates, amounts);
    const monthlyStats = aggregateMonths(dates, amounts, coveredMonths);
    const monthlyMm = Object.fromEntries(
      Object.entries(monthlyStats).map(([month, stats]) => [month, stats.accumulatedMm]),
    );

    return {
      ...point,
      sourceLatitude: era5Response.latitude,
      sourceLongitude: era5Response.longitude,
      accumulatedMm: round(amounts.reduce((sum, amount) => sum + amount, 0)),
      dryDays,
      averageDryDaysPerMonth: round(dryDays / coveredMonths.length),
      longestDrySpellDays: drySpell.days,
      longestDrySpellStart: drySpell.start,
      longestDrySpellEnd: drySpell.end,
      longestDrySpellMonth: drySpell.month,
      monthlyMm,
      monthlyStats,
    };
  });

  const totals = aggregatedPoints.map(({ accumulatedMm }) => accumulatedMm);
  const dryAverages = aggregatedPoints.map(({ averageDryDaysPerMonth }) => averageDryDaysPerMonth);
  const lastEra5Date = dates.filter((date) => !missingDates.includes(date)).at(-1);
  const isComposite = missingDates.length > 0;
  const isPartial = endDate < `${year}-09-30`;
  const monthCoverage = Object.fromEntries(
    coveredMonths.map((monthNumber) => {
      const monthDates = dates.filter((date) => Number(date.slice(5, 7)) === monthNumber);
      const start = monthDates[0];
      const end = monthDates.at(-1) ?? start;
      const targetDayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
      const datasets = missingDates.some((date) => Number(date.slice(5, 7)) === monthNumber)
        ? ["ECMWF ERA5", "NOAA GFS"]
        : ["ECMWF ERA5"];
      const monthIsPartial = monthDates.length !== targetDayCount;
      return [
        String(monthNumber),
        {
          start,
          end,
          targetDayCount,
          validDayCount: monthDates.length,
          isPartial: monthIsPartial,
          datasets,
          isComparable: !monthIsPartial && datasets.length === 1 && datasets[0] === "ECMWF ERA5",
        },
      ];
    }),
  );
  const output = {
    year,
    period: {
      start: startDate,
      end: endDate,
      months: coveredMonths,
      dryDayThresholdMm: DRY_DAY_THRESHOLD_MM,
      isPartial,
      monthCoverage,
      label: isPartial
        ? `1º de março a ${endDate.split("-").reverse().join("/")}`
        : "março a setembro",
      lastUpdatedAt: new Date().toISOString(),
    },
    source: {
      provider: "Open-Meteo",
      dataset: isComposite ? "ECMWF ERA5 + NOAA GFS" : "ECMWF ERA5",
      spatialResolution: isComposite ? "ERA5 0,25° + GFS 0,11°" : "0,25° (~25–28 km)",
      type: isComposite ? "Reanálise + modelo operacional recente" : "Reanálise meteorológica",
      url: isComposite
        ? "https://open-meteo.com/en/docs/gfs-api"
        : "https://open-meteo.com/en/docs/historical-weather-api",
      comparisonGroup: isComposite ? "era5-025-plus-gfs-partial" : "era5-025-mar-set",
      cellSelection: "nearest",
      segments: [
        {
          dataset: "ECMWF ERA5",
          start: startDate,
          end: lastEra5Date ?? startDate,
          dayCount: dates.length - missingDates.length,
          spatialResolution: "0,25°",
        },
        ...(isComposite
          ? [
              {
                dataset: "NOAA GFS",
                start: missingDates[0],
                end: missingDates.at(-1) ?? missingDates[0],
                dayCount: missingDates.length,
                spatialResolution: "0,11°",
              },
            ]
          : []),
      ],
      note: isComposite
        ? `ERA5 de ${startDate} a ${lastEra5Date}; NOAA GFS em ${missingDates.join(", ")}. Série provisória do ano em curso.`
        : `ERA5 de ${startDate} a ${endDate}.`,
    },
    quality: {
      status: isPartial || isComposite ? ("provisional" as const) : ("validated" as const),
      isComparable: !isPartial && !isComposite,
      expectedDayCount: dates.length,
      validDayCount: dates.length,
      missingDates: [],
      uniqueSourcePointCount: new Set(
        aggregatedPoints.map(
          ({ sourceLatitude, sourceLongitude }) => `${sourceLatitude},${sourceLongitude}`,
        ),
      ).size,
      warnings: [
        ...(isPartial ? ["Período incompleto: o acumulado termina antes de 30 de setembro."] : []),
        ...(isComposite
          ? ["Os dias mais recentes usam previsão/análise operacional GFS, não ERA5."]
          : []),
      ],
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

  await mkdir(OUTPUT_DIR, { recursive: true });
  const destination = path.join(OUTPUT_DIR, `${year}.json`);
  await writeFile(destination, `${JSON.stringify(output)}\n`, "utf8");
  console.log(
    `${year}: ${output.summary.meanAccumulatedMm} mm em média, ${aggregatedPoints.length} pontos, até ${endDate}.`,
  );
}

await main();
