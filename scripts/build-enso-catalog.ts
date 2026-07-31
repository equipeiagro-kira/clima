import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const ONI_PATH = path.join(ROOT, "sources", "oni.ascii.txt");
const OUTPUT_PATH = path.join(ROOT, "public", "data", "catalog.json");
const ONI_URL = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt";
const FIRST_YEAR = 1996;
const PERIOD_SEASONS = ["FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO"];

type EnsoPhase = "el_nino" | "la_nina" | "neutral";

async function loadLatestOni() {
  try {
    const response = await fetch(ONI_URL, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`NOAA respondeu ${response.status}.`);
    const source = await response.text();
    await writeFile(ONI_PATH, source, "utf8");
    return source;
  } catch (error) {
    console.warn(`Não foi possível atualizar o ONI; usando a cópia local. ${String(error)}`);
    return readFile(ONI_PATH, "utf8");
  }
}

function phaseFromMean(meanOni: number): EnsoPhase {
  if (meanOni >= 0.5) return "el_nino";
  if (meanOni <= -0.5) return "la_nina";
  return "neutral";
}

function labelForPhase(phase: EnsoPhase) {
  if (phase === "el_nino") return "El Niño";
  if (phase === "la_nina") return "La Niña";
  return "Neutro";
}

async function main() {
  const source = await loadLatestOni();
  const records = source
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((columns) => columns.length >= 4)
    .map(([season, year, , anomaly]) => ({
      season,
      year: Number(year),
      anomaly: Number(anomaly),
    }))
    .filter((record) => Number.isFinite(record.year) && Number.isFinite(record.anomaly));

  const currentYear = new Date().getUTCFullYear();
  const finalYear = Math.min(currentYear, Math.max(...records.map(({ year }) => year)));
  const years = Array.from({ length: finalYear - FIRST_YEAR + 1 }, (_, index) => {
    const year = FIRST_YEAR + index;
    const periodRecords = records.filter(
      (record) => record.year === year && PERIOD_SEASONS.includes(record.season),
    );

    const isProvisional = periodRecords.length !== PERIOD_SEASONS.length;
    if ((year < currentYear && isProvisional) || periodRecords.length === 0) {
      throw new Error(`ONI incompleto para ${year}: ${periodRecords.length} estações encontradas.`);
    }

    const meanOni = Number(
      (
        periodRecords.reduce((total, record) => total + record.anomaly, 0) / periodRecords.length
      ).toFixed(2),
    );
    const phase = phaseFromMean(meanOni);

    return {
      year,
      phase,
      phaseLabel: labelForPhase(phase),
      meanOni,
      isProvisional,
      observedSeasons: periodRecords.map(({ season }) => season),
      seasons: Object.fromEntries(periodRecords.map((record) => [record.season, record.anomaly])),
    };
  });

  const catalog = {
    generatedAt: new Date().toISOString(),
    period: {
      label: "Março a setembro",
      startMonth: 3,
      endMonth: 9,
      dryDayThresholdMm: 1,
    },
    methodology: {
      enso: "Predominância definida pela média do ONI nas estações móveis FMA a ASO: El Niño ≥ 0,5 °C; La Niña ≤ -0,5 °C; caso contrário, Neutro.",
      rainfall:
        "A série comparável de 1996 a 2025 usa exclusivamente ECMWF ERA5 em grade de 0,25°. Em 2026, o ERA5 cobre as datas já publicadas e o NOAA GFS completa apenas a cauda recente, marcada como provisória. O GFS não é usado como série desde 1996 porque seu arquivo homogêneo não cobre esse período.",
    },
    sources: [
      {
        name: "NOAA Climate Prediction Center — Oceanic Niño Index",
        url: "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt",
      },
      {
        name: "Open-Meteo Historical Weather API — ERA5",
        url: "https://open-meteo.com/en/docs/historical-weather-api",
      },
      {
        name: "Open-Meteo GFS API — NOAA GFS",
        url: "https://open-meteo.com/en/docs/gfs-api",
      },
      {
        name: "Copernicus Climate Data Store — ERA5",
        url: "https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels",
      },
      {
        name: "IBGE — Malhas territoriais",
        url: "https://servicodados.ibge.gov.br/api/v3/malhas/estados/14",
      },
      {
        name: "IBGE — Localidades do Brasil 2022",
        url: "https://www.ibge.gov.br/geociencias/organizacao-do-territorio/estrutura-territorial/27385-localidades.html",
      },
    ],
    availableYears: years.map(({ year }) => year),
    years,
  };

  await writeFile(OUTPUT_PATH, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
  console.log(`Catálogo ENSO criado para ${years.length} anos em ${OUTPUT_PATH}`);
}

await main();
