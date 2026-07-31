"use client";

import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  CalendarDays,
  Crosshair,
  Droplets,
  Gauge,
  MapPinned,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  monthName,
  RAINFALL_SCALE,
  type RainfallThresholds,
  rainfallRgb,
  rainfallThresholds,
} from "@/lib/rainfall";
import type {
  MapCity,
  RainfallAuditYear,
  RainfallPoint,
  RainfallScaleMode,
  RainfallYear,
  RoraimaBoundary,
} from "@/lib/types";
import { formatDecimal, formatMillimeters } from "@/lib/utils";

const VIEWBOX_WIDTH = 720;
const VIEWBOX_HEIGHT = 730;
const PADDING = 48;
const SURFACE_WIDTH = 180;
const SURFACE_HEIGHT = Math.round((SURFACE_WIDTH * VIEWBOX_HEIGHT) / VIEWBOX_WIDTH);
const NEIGHBOUR_COUNT = 4;

interface Projection {
  x: (longitude: number) => number;
  y: (latitude: number) => number;
  scale: number;
}

interface SurfaceSample {
  indices: [number, number, number, number];
  weights: [number, number, number, number];
}

const surfaceCache = new Map<string, SurfaceSample[]>();

function geometryPositions(boundary: RoraimaBoundary) {
  return boundary.features.flatMap(({ geometry }) => {
    return geometry.type === "Polygon" ? geometry.coordinates.flat() : geometry.coordinates.flat(2);
  });
}

function createProjection(boundary: RoraimaBoundary): Projection {
  const positions = geometryPositions(boundary);
  const longitudes = positions.map(([longitude]) => longitude);
  const latitudes = positions.map(([, latitude]) => latitude);
  const minimumLongitude = Math.min(...longitudes);
  const maximumLongitude = Math.max(...longitudes);
  const minimumLatitude = Math.min(...latitudes);
  const maximumLatitude = Math.max(...latitudes);
  const longitudeRange = maximumLongitude - minimumLongitude;
  const latitudeRange = maximumLatitude - minimumLatitude;
  const scale = Math.min(
    (VIEWBOX_WIDTH - PADDING * 2) / longitudeRange,
    (VIEWBOX_HEIGHT - PADDING * 2) / latitudeRange,
  );
  const contentWidth = longitudeRange * scale;
  const contentHeight = latitudeRange * scale;
  const horizontalOffset = (VIEWBOX_WIDTH - contentWidth) / 2;
  const verticalOffset = (VIEWBOX_HEIGHT - contentHeight) / 2;

  return {
    scale,
    x: (longitude) => horizontalOffset + (longitude - minimumLongitude) * scale,
    y: (latitude) => verticalOffset + (maximumLatitude - latitude) * scale,
  };
}

function ringPath(ring: number[][], projection: Projection) {
  return `${ring
    .map(([longitude, latitude], index) => {
      const command = index === 0 ? "M" : "L";
      return `${command}${projection.x(longitude).toFixed(2)},${projection.y(latitude).toFixed(2)}`;
    })
    .join(" ")} Z`;
}

function boundaryPath(boundary: RoraimaBoundary, projection: Projection) {
  return boundary.features
    .flatMap(({ geometry }) =>
      geometry.type === "Polygon"
        ? geometry.coordinates.map((ring) => ringPath(ring, projection))
        : geometry.coordinates.flatMap((polygon) =>
            polygon.map((ring) => ringPath(ring, projection)),
          ),
    )
    .join(" ");
}

function surfaceSamples(points: RainfallPoint[], projection: Projection) {
  const cacheKey = points
    .map(({ id, latitude, longitude }) => `${id}:${latitude}:${longitude}`)
    .join("|");
  const cached = surfaceCache.get(cacheKey);
  if (cached) return cached;

  const projectedPoints = points.map(({ longitude, latitude }) => ({
    x: projection.x(longitude),
    y: projection.y(latitude),
  }));
  const samples: SurfaceSample[] = [];

  for (let row = 0; row < SURFACE_HEIGHT; row += 1) {
    for (let column = 0; column < SURFACE_WIDTH; column += 1) {
      const x = ((column + 0.5) / SURFACE_WIDTH) * VIEWBOX_WIDTH;
      const y = ((row + 0.5) / SURFACE_HEIGHT) * VIEWBOX_HEIGHT;
      const nearest = Array.from({ length: NEIGHBOUR_COUNT }, () => ({
        index: 0,
        distanceSquared: Number.POSITIVE_INFINITY,
      }));

      projectedPoints.forEach((point, index) => {
        const distanceSquared = (point.x - x) ** 2 + (point.y - y) ** 2;
        if (distanceSquared >= nearest[NEIGHBOUR_COUNT - 1].distanceSquared) return;

        nearest[NEIGHBOUR_COUNT - 1] = { index, distanceSquared };
        nearest.sort((left, right) => left.distanceSquared - right.distanceSquared);
      });

      if (nearest[0].distanceSquared < 0.0001) {
        samples.push({
          indices: [nearest[0].index, nearest[1].index, nearest[2].index, nearest[3].index],
          weights: [1, 0, 0, 0],
        });
        continue;
      }

      const rawWeights = nearest.map(({ distanceSquared }) => 1 / Math.max(distanceSquared, 0.01));
      const totalWeight = rawWeights.reduce((sum, weight) => sum + weight, 0);
      samples.push({
        indices: [nearest[0].index, nearest[1].index, nearest[2].index, nearest[3].index],
        weights: rawWeights.map((weight) => weight / totalWeight) as [
          number,
          number,
          number,
          number,
        ],
      });
    }
  }

  surfaceCache.set(cacheKey, samples);
  return samples;
}

function formatShortDate(date: string) {
  if (!date) return "—";
  return format(parseISO(date), "d 'de' MMM", { locale: ptBR });
}

function formatDayCount(value: number | undefined) {
  if (value === undefined) return "—";
  return `${value} ${value === 1 ? "dia" : "dias"}`;
}

function PointDetail({
  point,
  periodLabel,
  datasetLabel,
  isMonthly,
  isPartial,
  observedDayCount,
  onClose,
}: {
  point: RainfallPoint;
  periodLabel: string;
  datasetLabel: string;
  isMonthly: boolean;
  isPartial: boolean;
  observedDayCount?: number;
  onClose: () => void;
}) {
  return (
    <aside className="point-detail" aria-live="polite">
      <div className="point-detail__header">
        <div>
          <span className="eyebrow">Célula selecionada</span>
          <h3>{point.id}</h3>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          autoFocus
          onClick={onClose}
          aria-label="Fechar detalhes do ponto"
        >
          <X size={18} />
        </Button>
      </div>

      <div className="point-detail__hero">
        <Droplets size={21} aria-hidden="true" />
        <span>
          <small>Acumulado · {periodLabel}</small>
          <strong>{formatMillimeters(point.accumulatedMm)}</strong>
        </span>
      </div>

      <dl className="point-detail__metrics">
        <div>
          <dt>
            {isMonthly
              ? "Dias sem chuva no mês"
              : isPartial
                ? "Média por mês observado"
                : "Média mensal de dias secos"}
          </dt>
          <dd>
            {isMonthly
              ? formatDayCount(point.dryDays)
              : `${formatDecimal(point.averageDryDaysPerMonth)} dias`}
          </dd>
        </div>
        <div>
          <dt>{isMonthly ? "Maior sequência sem chuva" : "Maior período sem chuva"}</dt>
          <dd>{formatDayCount(point.longestDrySpellDays)}</dd>
        </div>
        <div>
          <dt>Quando ocorreu</dt>
          <dd>
            {point.longestDrySpellDays > 0
              ? `${formatShortDate(point.longestDrySpellStart)} — ${formatShortDate(
                  point.longestDrySpellEnd,
                )}`
              : "Não ocorreu"}
          </dd>
        </div>
        <div>
          <dt>{isMonthly ? "Dias observados" : "Mês predominante da estiagem"}</dt>
          <dd className="capitalize">
            {isMonthly ? formatDayCount(observedDayCount) : point.longestDrySpellMonth}
          </dd>
        </div>
      </dl>

      <div className="point-detail__location">
        <MapPinned size={15} aria-hidden="true" />
        {formatDecimal(point.sourceLatitude)}°, {formatDecimal(point.sourceLongitude)}°
        <span>{datasetLabel}</span>
      </div>
    </aside>
  );
}

function PeriodSelector({
  rainfall,
  years,
  selectedYear,
  onYearChange,
  selectedMonth,
  onMonthChange,
  availableMonths,
}: {
  rainfall?: RainfallYear;
  years: number[];
  selectedYear: number;
  onYearChange: (year: number) => void;
  selectedMonth: number | null;
  onMonthChange: (month: number | null) => void;
  availableMonths: number[];
}) {
  const seasonLabel = rainfall?.period.isPartial
    ? (rainfall.period.label ?? "Período disponível")
    : "Mar–Set · acumulado";

  return (
    <div className="map-period-selector">
      <div className="map-period-selector__title">
        <CalendarDays size={14} aria-hidden="true" />
        Período do mapa
      </div>
      <label>
        <span>Mês</span>
        <select
          value={selectedMonth === null ? "season" : String(selectedMonth)}
          onChange={(event) =>
            onMonthChange(event.target.value === "season" ? null : Number(event.target.value))
          }
          aria-label="Selecionar mês do mapa"
        >
          <option value="season">{seasonLabel}</option>
          {availableMonths.map((month) => {
            const coverage = rainfall?.period.monthCoverage?.[String(month)];
            const partialSuffix =
              coverage?.isPartial && coverage.end
                ? ` · até ${coverage.end.slice(8, 10)}/${coverage.end.slice(5, 7)}`
                : "";
            return (
              <option key={month} value={month}>
                {monthName(month).replace(/^./, (letter) => letter.toUpperCase())}
                {partialSuffix}
              </option>
            );
          })}
        </select>
      </label>
      <label>
        <span>Ano</span>
        <select
          value={selectedYear}
          onChange={(event) => onYearChange(Number(event.target.value))}
          aria-label="Selecionar ano do mapa"
        >
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function RainfallMap({
  boundary,
  cities,
  rainfall,
  periodSource,
  audit,
  absoluteThresholds,
  selectedPointId,
  onSelectPoint,
  selectedMonth,
  onMonthChange,
  years,
  selectedYear,
  onYearChange,
  availableMonths,
  isLoading,
}: {
  boundary: RoraimaBoundary;
  cities: MapCity[];
  rainfall?: RainfallYear;
  periodSource?: RainfallYear;
  audit?: RainfallAuditYear;
  absoluteThresholds: RainfallThresholds;
  selectedPointId: string | null;
  onSelectPoint: (pointId: string | null) => void;
  selectedMonth: number | null;
  onMonthChange: (month: number | null) => void;
  years: number[];
  selectedYear: number;
  onYearChange: (year: number) => void;
  availableMonths: number[];
  isLoading: boolean;
}) {
  const [scaleMode, setScaleMode] = useState<RainfallScaleMode>("absolute");
  const [focusedPointId, setFocusedPointId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const points = rainfall?.points ?? [];
  const projection = useMemo(() => createProjection(boundary), [boundary]);
  const path = useMemo(() => boundaryPath(boundary, projection), [boundary, projection]);
  const selectedPoint = points.find(({ id }) => id === selectedPointId) ?? null;
  const relativeThresholds = useMemo(
    () => rainfallThresholds(points.map(({ accumulatedMm }) => accumulatedMm)),
    [points],
  );
  const thresholds = scaleMode === "absolute" ? absoluteThresholds : relativeThresholds;
  const samples = useMemo(
    () => (points.length ? surfaceSamples(points, projection) : []),
    [points, projection],
  );
  const periodLabel = rainfall?.period.label ?? "março a setembro";
  const datasetLabel = rainfall?.source.dataset ?? "grade climática";
  const isMonthly = rainfall?.period.months.length === 1;
  const isComparable = isMonthly
    ? (rainfall?.quality?.isComparable ?? false)
    : (audit?.isComparable ?? rainfall?.quality?.isComparable ?? false);

  useEffect(() => {
    if (points.length === 0) {
      setFocusedPointId(null);
      return;
    }
    if (!focusedPointId || !points.some(({ id }) => id === focusedPointId)) {
      setFocusedPointId(points[0].id);
    }
  }, [focusedPointId, points]);

  function movePointFocus(pointId: string, direction: number) {
    const currentPointIndex = points.findIndex(({ id }) => id === pointId);
    const nextPointIndex = (currentPointIndex + direction + points.length) % points.length;
    const nextPointId = points[nextPointIndex]?.id;
    if (!nextPointId) return;
    setFocusedPointId(nextPointId);
    window.requestAnimationFrame(() => {
      document.getElementById(`map-point-${nextPointId}`)?.focus();
    });
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, VIEWBOX_WIDTH, VIEWBOX_HEIGHT);
    if (points.length === 0 || samples.length === 0) return;

    const surface = document.createElement("canvas");
    surface.width = SURFACE_WIDTH;
    surface.height = SURFACE_HEIGHT;
    const surfaceContext = surface.getContext("2d");
    if (!surfaceContext) return;
    const image = surfaceContext.createImageData(SURFACE_WIDTH, SURFACE_HEIGHT);

    samples.forEach(({ indices, weights }, sampleIndex) => {
      const amount =
        points[indices[0]].accumulatedMm * weights[0] +
        points[indices[1]].accumulatedMm * weights[1] +
        points[indices[2]].accumulatedMm * weights[2] +
        points[indices[3]].accumulatedMm * weights[3];
      const [red, green, blue] = rainfallRgb(amount, thresholds);
      const pixelIndex = sampleIndex * 4;
      image.data[pixelIndex] = Math.round(red);
      image.data[pixelIndex + 1] = Math.round(green);
      image.data[pixelIndex + 2] = Math.round(blue);
      image.data[pixelIndex + 3] = 255;
    });

    surfaceContext.putImageData(image, 0, 0);
    context.save();
    context.clip(new Path2D(path), "evenodd");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(surface, 0, 0, VIEWBOX_WIDTH, VIEWBOX_HEIGHT);
    context.restore();
  }, [path, points, samples, thresholds]);

  return (
    <div className="map-shell">
      <div className="map-meta">
        <span>
          <Crosshair size={14} aria-hidden="true" />
          {audit?.uniqueSourcePointCount ?? (points.length || 292)} células de referência
        </span>
        <span>
          <Gauge size={14} aria-hidden="true" />
          {datasetLabel}
        </span>
        <span className={isComparable ? "is-validated" : "is-provisional"}>
          {isComparable ? <ShieldCheck size={14} /> : <TriangleAlert size={14} />}
          {isComparable ? "comparável" : "provisório"}
        </span>
      </div>

      <div className="map-tools">
        <fieldset className="map-scale-switch">
          <legend>Modo da escala de chuva</legend>
          <button
            type="button"
            className={scaleMode === "absolute" ? "is-active" : undefined}
            aria-pressed={scaleMode === "absolute"}
            onClick={() => setScaleMode("absolute")}
          >
            Comparar anos
          </button>
          <button
            type="button"
            className={scaleMode === "relative" ? "is-active" : undefined}
            aria-pressed={scaleMode === "relative"}
            onClick={() => setScaleMode("relative")}
          >
            Contraste do {isMonthly ? "mês" : "ano"}
          </button>
        </fieldset>
        <PeriodSelector
          rainfall={periodSource}
          years={years}
          selectedYear={selectedYear}
          onYearChange={onYearChange}
          selectedMonth={selectedMonth}
          onMonthChange={onMonthChange}
          availableMonths={availableMonths}
        />
      </div>

      <div className="map-visual">
        <canvas
          ref={canvasRef}
          className="rainfall-surface"
          width={VIEWBOX_WIDTH}
          height={VIEWBOX_HEIGHT}
          data-loading={isLoading || undefined}
        />
        {/* biome-ignore lint/a11y/useSemanticElements: SVG interativo não possui equivalente fieldset válido dentro desta camada gráfica. */}
        <svg
          className="rainfall-map"
          viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
          role="group"
          aria-label={`Mapa interativo de Roraima colorido pelo acumulado de chuva em ${periodLabel}`}
        >
          <desc>
            Sedes municipais identificadas: {cities.map(({ name }) => name).join(", ")}. Use Tab
            para entrar na grade, as setas para percorrer os pontos e Enter para abrir detalhes.
          </desc>
          <defs>
            <filter id="point-glow" x="-300%" y="-300%" width="700%" height="700%">
              <feGaussianBlur stdDeviation="5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <path className="state-fill" d={path} fill="rgba(255,255,255,.04)" fillRule="evenodd" />
          <path
            className="state-outline"
            d={path}
            fill="none"
            fillRule="evenodd"
            stroke="rgba(17,36,40,.88)"
            strokeWidth="2.4"
            vectorEffect="non-scaling-stroke"
          />

          <g className="city-labels">
            {cities.map((city) => {
              const x = projection.x(city.longitude);
              const y = projection.y(city.latitude);
              const dx = city.labelDx ?? 8;
              const dy = city.labelDy ?? -7;
              return (
                <g key={city.id} className="city-label">
                  <line x1={x} y1={y} x2={x + dx * 0.72} y2={y + dy * 0.72} />
                  <circle cx={x} cy={y} r={3.1} />
                  <text
                    x={x + dx}
                    y={y + dy}
                    textAnchor={city.textAnchor ?? "start"}
                    dominantBaseline="central"
                  >
                    {city.name}
                  </text>
                </g>
              );
            })}
          </g>

          <g className="map-points" aria-label="Pontos da grade pluviométrica">
            {points.map((point) => {
              const isSelected = point.id === selectedPointId;
              const x = projection.x(point.longitude);
              const y = projection.y(point.latitude);
              return (
                <g key={point.id}>
                  {/* biome-ignore lint/a11y/useSemanticElements: SVG não aceita button; a área circular mantém teclado e nome acessível. */}
                  <circle
                    id={`map-point-${point.id}`}
                    className="map-point-hit"
                    cx={x}
                    cy={y}
                    r={9}
                    fill="transparent"
                    role="button"
                    aria-label={`${point.id}, ${formatMillimeters(point.accumulatedMm)}. Ver detalhes.`}
                    tabIndex={focusedPointId === point.id ? 0 : -1}
                    onFocus={() => setFocusedPointId(point.id)}
                    onClick={() => {
                      setFocusedPointId(point.id);
                      onSelectPoint(point.id);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectPoint(point.id);
                      }
                      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                        event.preventDefault();
                        movePointFocus(point.id, 1);
                      }
                      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                        event.preventDefault();
                        movePointFocus(point.id, -1);
                      }
                    }}
                  >
                    <title>
                      {point.id}: {formatMillimeters(point.accumulatedMm)}
                    </title>
                  </circle>
                  <circle
                    className="map-point"
                    cx={x}
                    cy={y}
                    r={isSelected ? 6.5 : 1.85}
                    fill="#ffd64f"
                    stroke={isSelected ? "#fff8d6" : "rgba(17,36,40,.65)"}
                    strokeWidth={isSelected ? 2 : 0.55}
                    filter={isSelected ? "url(#point-glow)" : undefined}
                  />
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div
        className="rain-legend"
        role="img"
        aria-label="Escala do acumulado de chuva em milímetros"
      >
        <div className="rain-legend__mode">
          {scaleMode === "absolute"
            ? `Escala fixa · ${isMonthly && selectedMonth ? `${monthName(selectedMonth)} · ` : ""}ERA5 P2–P98`
            : `Escala relativa · quartis do ${isMonthly ? "mês" : "ano"}`}
        </div>
        <div className="rain-legend__header">
          <span>Menos chuva</span>
          <strong>Mais chuva · mm</strong>
        </div>
        <div
          className="rain-legend__bar"
          style={{
            background: `linear-gradient(90deg, ${RAINFALL_SCALE.stops
              .map((stop) => stop.color)
              .join(", ")})`,
          }}
        />
        <div className="rain-legend__values">
          {RAINFALL_SCALE.stops.map((stop, index) => (
            <span key={stop.position}>{Math.round(thresholds[index])}</span>
          ))}
        </div>
      </div>

      {!isComparable && rainfall && (
        <div className="map-comparison-warning">
          <TriangleAlert size={14} />
          Período parcial ou provisório: use “Contraste do {isMonthly ? "mês" : "ano"}” para
          analisar apenas o padrão espacial de {periodLabel}.
        </div>
      )}

      {isLoading && (
        <div className="map-loading" role="status">
          <span />
          Carregando o campo de chuva…
        </div>
      )}

      {selectedPoint && (
        <PointDetail
          point={selectedPoint}
          periodLabel={periodLabel}
          datasetLabel={datasetLabel.includes("GFS") ? "grade ERA5 de referência" : datasetLabel}
          isMonthly={isMonthly}
          isPartial={rainfall?.period.isPartial ?? false}
          observedDayCount={rainfall?.quality?.validDayCount}
          onClose={() => {
            const pointId = selectedPoint.id;
            onSelectPoint(null);
            window.requestAnimationFrame(() => {
              document.getElementById(`map-point-${pointId}`)?.focus();
            });
          }}
        />
      )}
    </div>
  );
}
