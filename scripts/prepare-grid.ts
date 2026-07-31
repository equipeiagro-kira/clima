import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";

const ROOT = process.cwd();
const BOUNDARY_PATH = path.join(ROOT, "public", "data", "roraima.geo.json");
const OUTPUT_PATH = path.join(ROOT, "public", "data", "roraima-grid.json");
const GRID_STEP_DEGREES = 0.25;

type SupportedGeometry = Polygon | MultiPolygon;

function pointInRing(point: Position, ring: Position[]) {
  const [x, y] = point;
  let inside = false;

  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi, yi] = ring[index];
    const [xj, yj] = ring[previous];
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;

    if (intersects) inside = !inside;
  }

  return inside;
}

function pointInPolygon(point: Position, polygon: Position[][]) {
  if (!pointInRing(point, polygon[0])) return false;
  return polygon.slice(1).every((hole) => !pointInRing(point, hole));
}

function containsPoint(point: Position, geometry: SupportedGeometry) {
  if (geometry.type === "Polygon") return pointInPolygon(point, geometry.coordinates);
  return geometry.coordinates.some((polygon) => pointInPolygon(point, polygon));
}

function flattenPositions(geometry: SupportedGeometry): Position[] {
  return geometry.type === "Polygon" ? geometry.coordinates.flat() : geometry.coordinates.flat(2);
}

function roundCoordinate(value: number) {
  return Number(value.toFixed(4));
}

async function main() {
  const boundary = JSON.parse(
    await readFile(BOUNDARY_PATH, "utf8"),
  ) as FeatureCollection<SupportedGeometry>;
  const geometry = boundary.features[0]?.geometry;

  if (!geometry) throw new Error("O limite de Roraima não contém uma geometria válida.");

  const positions = flattenPositions(geometry);
  const longitudes = positions.map(([longitude]) => longitude);
  const latitudes = positions.map(([, latitude]) => latitude);
  const bounds = {
    minLongitude: Math.min(...longitudes),
    minLatitude: Math.min(...latitudes),
    maxLongitude: Math.max(...longitudes),
    maxLatitude: Math.max(...latitudes),
  };

  const points: Array<{ id: string; latitude: number; longitude: number }> = [];
  const firstLongitude = Math.ceil(bounds.minLongitude / GRID_STEP_DEGREES) * GRID_STEP_DEGREES;
  const firstLatitude = Math.ceil(bounds.minLatitude / GRID_STEP_DEGREES) * GRID_STEP_DEGREES;

  for (
    let latitude = firstLatitude;
    latitude <= bounds.maxLatitude;
    latitude += GRID_STEP_DEGREES
  ) {
    for (
      let longitude = firstLongitude;
      longitude <= bounds.maxLongitude;
      longitude += GRID_STEP_DEGREES
    ) {
      const normalizedLatitude = roundCoordinate(latitude);
      const normalizedLongitude = roundCoordinate(longitude);

      if (!containsPoint([normalizedLongitude, normalizedLatitude], geometry)) continue;

      points.push({
        id: `RR-${String(points.length + 1).padStart(3, "0")}`,
        latitude: normalizedLatitude,
        longitude: normalizedLongitude,
      });
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    source: {
      name: "IBGE — Malha de Roraima",
      url: "https://servicodados.ibge.gov.br/api/v3/malhas/estados/14",
    },
    grid: {
      stepDegrees: GRID_STEP_DEGREES,
      nominalSizeKm: 27,
      projection: "WGS84",
      rationale: "Alinhado à resolução de 0,25° da precipitação ERA5.",
    },
    bounds,
    points,
  };

  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Grade criada com ${points.length} pontos em ${OUTPUT_PATH}`);
}

await main();
