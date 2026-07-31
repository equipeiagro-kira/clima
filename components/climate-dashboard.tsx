"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarSearch,
  CloudRain,
  Database,
  Info,
  Pause,
  Play,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Wifi,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import { ExaAgroMark, RubisckMark } from "@/components/brand-marks";
import { RainfallMap } from "@/components/rainfall-map";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  getRainfallYear,
  monthName,
  RAINFALL_DATA_VERSION,
  type RainfallThresholds,
  selectRainfallPeriod,
} from "@/lib/rainfall";
import type {
  CatalogYear,
  ClimateCatalog,
  MapCity,
  RainfallAudit,
  RainfallYear,
  RoraimaBoundary,
} from "@/lib/types";
import { cn, formatDecimal, formatMillimeters } from "@/lib/utils";

const ANIMATION_INTERVAL_MS = 1700;

function phaseDescription(climate: CatalogYear) {
  if (climate.isProvisional) return "Classificação parcial com o ONI já publicado";
  if (climate.phase === "el_nino") return "Predomínio de águas mais quentes no Pacífico";
  if (climate.phase === "la_nina") return "Predomínio de águas mais frias no Pacífico";
  return "Condições do Pacífico dentro da faixa neutra";
}

function YearOverview({
  year,
  climate,
  rainfall,
  isFetching,
}: {
  year: number;
  climate: CatalogYear;
  rainfall?: RainfallYear;
  isFetching: boolean;
}) {
  const displayedRainfall = rainfall?.year === year ? rainfall : undefined;

  return (
    <Card className="year-overview">
      <div className="year-overview__year">
        <span>Ano de referência</span>
        <strong>{year}</strong>
      </div>
      <div className="year-overview__phase">
        <span className={cn("phase-dot", `phase-dot--${climate.phase}`)} />
        <div>
          <small>Predominância ENSO</small>
          <strong>
            {climate.phaseLabel}
            {climate.isProvisional && <sup>provisório</sup>}
          </strong>
          <span>{phaseDescription(climate)}</span>
        </div>
      </div>
      <div className="year-overview__oni">
        <small>ONI médio</small>
        <strong>
          {climate.meanOni > 0 ? "+" : ""}
          {formatDecimal(climate.meanOni)} °C
        </strong>
        <span>
          {climate.observedSeasons?.at(0) ?? "FMA"} a {climate.observedSeasons?.at(-1) ?? "ASO"}
        </span>
      </div>
      <div className={cn("year-overview__rain", isFetching && "is-updating")}>
        <CloudRain size={24} aria-hidden="true" />
        <div>
          <small>Média de todos os pontos</small>
          <strong>
            {displayedRainfall
              ? formatMillimeters(displayedRainfall.summary.meanAccumulatedMm)
              : "—"}
          </strong>
          <span>{displayedRainfall?.period.label ?? "março a setembro"}</span>
        </div>
      </div>
    </Card>
  );
}

function TimelineControls({
  climates,
  selectedYear,
  isPlaying,
  onPlayingChange,
  onYearChange,
}: {
  climates: CatalogYear[];
  selectedYear: number;
  isPlaying: boolean;
  onPlayingChange: (playing: boolean) => void;
  onYearChange: (year: number) => void;
}) {
  const years = climates.map(({ year }) => year);
  const currentIndex = years.indexOf(selectedYear);
  const isFirstYear = currentIndex === 0;
  const isLastYear = currentIndex === years.length - 1;

  return (
    <Card className="timeline-panel">
      <div className="timeline-panel__controls">
        <Button
          type="button"
          className="play-button"
          onClick={() => onPlayingChange(!isPlaying)}
          aria-label={isPlaying ? "Pausar animação" : "Reproduzir animação"}
        >
          {isPlaying ? (
            <Pause size={19} fill="currentColor" />
          ) : (
            <Play size={19} fill="currentColor" />
          )}
          {isPlaying ? "Pausar" : "Play"}
        </Button>
        <Button
          type="button"
          variant="icon"
          size="icon"
          disabled={isFirstYear}
          onClick={() => onYearChange(years[currentIndex - 1])}
          aria-label="Voltar um ano"
        >
          <SkipBack size={18} />
        </Button>
        <Button
          type="button"
          variant="icon"
          size="icon"
          disabled={isLastYear}
          onClick={() => onYearChange(years[currentIndex + 1])}
          aria-label="Avançar um ano"
        >
          <SkipForward size={18} />
        </Button>
      </div>

      <div className="timeline-panel__slider">
        <div className="range-labels">
          <span>{years[0]}</span>
          <strong>{selectedYear}</strong>
          <span>{years[years.length - 1]}</span>
        </div>
        <input
          type="range"
          min={0}
          max={years.length - 1}
          value={currentIndex}
          onChange={(event) => {
            onPlayingChange(false);
            onYearChange(years[Number(event.target.value)]);
          }}
          aria-label="Selecionar ano na linha do tempo"
          style={{ "--range-progress": `${(currentIndex / (years.length - 1)) * 100}%` } as never}
        />
        <div className="range-ticks" aria-hidden="true">
          {climates.map((climate, index) => (
            <span
              key={climate.year}
              className={index <= currentIndex ? "is-past" : undefined}
              data-phase={climate.phase}
              style={{ left: `${(index / (years.length - 1)) * 100}%` }}
            />
          ))}
        </div>
      </div>
    </Card>
  );
}

function YearSearch({
  years,
  selectedYear,
  onYearChange,
}: {
  years: number[];
  selectedYear: number;
  onYearChange: (year: number) => void;
}) {
  const [value, setValue] = useState(String(selectedYear));
  const [error, setError] = useState("");

  useEffect(() => {
    setValue(String(selectedYear));
    setError("");
  }, [selectedYear]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedYear = Number(value);

    if (!years.includes(parsedYear)) {
      setError(`Escolha um ano entre ${years[0]} e ${years[years.length - 1]}.`);
      return;
    }

    setError("");
    onYearChange(parsedYear);
  }

  return (
    <Card className="year-search">
      <div>
        <CalendarSearch size={22} aria-hidden="true" />
        <span>
          <small>Busca direta</small>
          <strong>Ir para um ano específico</strong>
        </span>
      </div>
      <form onSubmit={handleSubmit}>
        <label htmlFor="year-search-input">Ano</label>
        <input
          id="year-search-input"
          type="number"
          min={years[0]}
          max={years[years.length - 1]}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-describedby={error ? "year-search-error" : undefined}
        />
        <Button type="submit">
          <Search size={17} />
          Buscar
        </Button>
      </form>
      {error && (
        <p id="year-search-error" className="form-error">
          {error}
        </p>
      )}
    </Card>
  );
}

export function ClimateDashboard({
  catalog,
  rainfallAudit,
  boundary,
  cities,
}: {
  catalog: ClimateCatalog;
  rainfallAudit: RainfallAudit;
  boundary: RoraimaBoundary;
  cities: MapCity[];
}) {
  const years = catalog.availableYears;
  const [selectedYear, setSelectedYear] = useState(years[years.length - 1]);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const queryClient = useQueryClient();
  const climate = catalog.years.find(({ year }) => year === selectedYear) ?? catalog.years[0];
  const selectedYearAudit = rainfallAudit.years.find(({ year }) => year === selectedYear);
  const currentIndex = years.indexOf(selectedYear);

  const query = useQuery({
    queryKey: ["rainfall", RAINFALL_DATA_VERSION, selectedYear],
    queryFn: () => getRainfallYear(selectedYear),
    staleTime: selectedYear === new Date().getFullYear() ? 5 * 60 * 1000 : Number.POSITIVE_INFINITY,
  });

  const changeYear = useCallback(
    (year: number) => {
      if (!years.includes(year)) return;
      setIsPlaying(false);
      setSelectedYear(year);
    },
    [years],
  );
  const changeMonth = useCallback((month: number | null) => {
    setIsPlaying(false);
    setSelectedMonth(month);
  }, []);

  useEffect(() => {
    if (!isPlaying) return;

    const interval = window.setInterval(() => {
      setSelectedYear((currentYear) => {
        const index = years.indexOf(currentYear);
        return years[(index + 1) % years.length];
      });
    }, ANIMATION_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [isPlaying, years]);

  useEffect(() => {
    const nearbyYears = [years[currentIndex - 1], years[currentIndex + 1]].filter(Boolean);
    for (const year of nearbyYears) {
      void queryClient.prefetchQuery({
        queryKey: ["rainfall", RAINFALL_DATA_VERSION, year],
        queryFn: () => getRainfallYear(year),
        staleTime: Number.POSITIVE_INFINITY,
      });
    }
  }, [currentIndex, queryClient, years]);

  const rainfallForSelectedYear = query.data?.year === selectedYear ? query.data : undefined;

  useEffect(() => {
    if (
      selectedMonth !== null &&
      rainfallForSelectedYear &&
      !rainfallForSelectedYear.period.months.includes(selectedMonth)
    ) {
      if (isPlaying) {
        setSelectedYear(years[(currentIndex + 1) % years.length]);
      } else {
        setSelectedMonth(null);
      }
    }
  }, [currentIndex, isPlaying, rainfallForSelectedYear, selectedMonth, years]);

  const displayedRainfall = useMemo(
    () =>
      rainfallForSelectedYear
        ? selectRainfallPeriod(rainfallForSelectedYear, selectedMonth)
        : undefined,
    [rainfallForSelectedYear, selectedMonth],
  );
  const absoluteThresholds = (
    selectedMonth === null
      ? rainfallAudit.scale.stopsMm
      : rainfallAudit.monthlyScales?.[String(selectedMonth)]?.stopsMm
  ) as RainfallThresholds | undefined;
  const periodDataError = Boolean(
    selectedMonth !== null &&
      rainfallForSelectedYear &&
      (!displayedRainfall || !absoluteThresholds),
  );

  const selectedPointExists = useMemo(
    () => displayedRainfall?.points.some(({ id }) => id === selectedPointId) ?? false,
    [displayedRainfall, selectedPointId],
  );

  useEffect(() => {
    if (selectedPointId && displayedRainfall && !selectedPointExists) setSelectedPointId(null);
  }, [displayedRainfall, selectedPointExists, selectedPointId]);

  return (
    <div className="climate-app" id="topo" data-enso={climate.phase}>
      <div className="ambient ambient--one" />
      <div className="ambient ambient--two" />
      <div className="orbital-lines" aria-hidden="true" />

      <header className="site-header">
        <div className="site-header__inner">
          <ExaAgroMark />
          <nav className="main-navigation" aria-label="Navegação principal">
            <a href="#precipitacao">PRECIPITAÇÃO</a>
            <a href="#linha-do-tempo">HISTÓRICO</a>
            <a href="#buscar-ano">DADOS</a>
            <a href="#metodologia">METODOLOGIA</a>
          </nav>
          <div className="header-status" title="Dados atualizados">
            <span>
              <Wifi size={17} />
            </span>
            <b title="Brasil">🇧🇷</b>
          </div>
        </div>
      </header>

      <main>
        <section className="hero-copy">
          <span className="eyebrow">
            <CloudRain size={15} />
            Inteligência pluviométrica de Roraima
          </span>
          <h1>
            O ritmo da chuva,
            <span> ano após ano.</span>
          </h1>
          <p>
            Explore o acumulado entre março e setembro, compare os ciclos ENSO e acompanhe 2026 até
            a atualização mais recente.
          </p>
          <div className="hero-period">
            <span className="live-indicator" />
            Série histórica
            <strong>1996 — 2026</strong>
          </div>
        </section>

        <YearOverview
          year={selectedYear}
          climate={climate}
          rainfall={displayedRainfall}
          isFetching={query.isFetching}
        />

        <section className="map-section" id="precipitacao">
          <div className="map-climate-backdrop" aria-hidden="true">
            <span>{climate.phaseLabel}</span>
            <small>
              {climate.isProvisional ? "classificação provisória" : "predominância do ano"}
            </small>
          </div>
          <div className="map-section__heading">
            <div>
              <span className="eyebrow">Campo espacial de precipitação</span>
              <h2>
                {selectedMonth !== null
                  ? `Acumulado em ${
                      displayedRainfall?.period.label ??
                      `${monthName(selectedMonth)} de ${selectedYear}`
                    }`
                  : displayedRainfall?.period.isPartial
                    ? `Acumulado de ${displayedRainfall.period.label}`
                    : "Acumulado de março a setembro"}
              </h2>
            </div>
            <div className="map-section__hint">
              <span className="yellow-point" />
              Clique nos pontos amarelos para ver os detalhes
            </div>
          </div>

          {query.isError || periodDataError || !absoluteThresholds ? (
            <Card className="data-error">
              <Info size={26} />
              <div>
                <h3>
                  {periodDataError
                    ? "Os indicadores mensais não estão disponíveis"
                    : "Não foi possível abrir este ano"}
                </h3>
                <p>
                  {periodDataError
                    ? `O arquivo de ${selectedYear} não contém métricas e escala validadas para ${monthName(
                        selectedMonth ?? 0,
                      )}.`
                    : query.error?.message}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => (periodDataError ? changeMonth(null) : void query.refetch())}
              >
                <RotateCcw size={17} />
                {periodDataError ? "Voltar ao período completo" : "Tentar novamente"}
              </Button>
            </Card>
          ) : (
            <RainfallMap
              boundary={boundary}
              cities={cities}
              rainfall={displayedRainfall}
              periodSource={rainfallForSelectedYear}
              audit={selectedYearAudit}
              absoluteThresholds={absoluteThresholds}
              selectedPointId={selectedPointId}
              onSelectPoint={setSelectedPointId}
              selectedMonth={selectedMonth}
              onMonthChange={changeMonth}
              years={years}
              selectedYear={selectedYear}
              onYearChange={changeYear}
              availableMonths={rainfallForSelectedYear?.period.months ?? []}
              isLoading={query.isPending}
            />
          )}
        </section>

        <section id="linha-do-tempo">
          <TimelineControls
            climates={catalog.years}
            selectedYear={selectedYear}
            isPlaying={isPlaying}
            onPlayingChange={setIsPlaying}
            onYearChange={changeYear}
          />
        </section>

        <section id="buscar-ano">
          <YearSearch years={years} selectedYear={selectedYear} onYearChange={changeYear} />
        </section>

        <Card className="methodology-note" id="metodologia">
          <Info size={21} aria-hidden="true" />
          <div>
            <strong>Como ler este mapa</strong>
            <p>
              {catalog.methodology.rainfall} Dia seco: chuva diária abaixo de{" "}
              {formatDecimal(catalog.period.dryDayThresholdMm)} mm. “Comparar anos” mantém uma
              escala ERA5 fixa ({absoluteThresholds?.join(" / ") ?? "indisponível"} mm
              {selectedMonth !== null ? ` para ${monthName(selectedMonth)}` : ""}); “Contraste do{" "}
              {selectedMonth !== null ? "mês" : "ano"}” recalcula os quartis apenas para destacar o
              padrão espacial do período selecionado. Vermelho indica menor acumulado e verde,
              maior. {catalog.methodology.enso}
            </p>
            {displayedRainfall?.source.note && (
              <p className="current-source-note">{displayedRainfall.source.note}</p>
            )}
          </div>
        </Card>
      </main>

      <footer className="site-footer">
        <div className="footer-sources">
          <span>
            <Database size={16} />
            Fontes dos dados
          </span>
          <nav aria-label="Fontes dos dados">
            {catalog.sources.map((source) => (
              <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
                {source.name}
              </a>
            ))}
          </nav>
        </div>
        <div className="footer-brand">
          <RubisckMark />
          <p>
            © 2026 RUBISCK. Todos os direitos reservados.
            <span>Visualização para apoio à análise; não substitui pluviômetros locais.</span>
          </p>
        </div>
      </footer>
    </div>
  );
}
