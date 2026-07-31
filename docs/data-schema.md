# Esquema dos dados climáticos

Cada arquivo `public/data/rainfall/{ano}.json` contém somente os indicadores necessários à
interface.

```ts
interface RainfallYear {
  year: number;
  period: {
    start: string;
    end: string;
    months: number[];
    dryDayThresholdMm: number;
    isPartial?: boolean;
    label?: string;
    lastUpdatedAt?: string;
    monthCoverage?: Record<string, {
      start: string;
      end: string;
      targetDayCount: number;
      validDayCount: number;
      isPartial: boolean;
      datasets: string[];
      isComparable: boolean;
    }>;
  };
  source: {
    provider: string;
    dataset: string;
    spatialResolution: string;
    type: string;
    url: string;
    note?: string;
    comparisonGroup?: string;
    cellSelection?: string;
    segments?: Array<{
      dataset: string;
      start: string;
      end: string;
      dayCount: number;
      spatialResolution: string;
    }>;
  };
  quality?: {
    status: "validated" | "provisional";
    isComparable: boolean;
    expectedDayCount: number;
    validDayCount: number;
    missingDates: string[];
    uniqueSourcePointCount: number;
    warnings: string[];
  };
  summary: {
    pointCount: number;
    meanAccumulatedMm: number;
    minimumAccumulatedMm: number;
    maximumAccumulatedMm: number;
    meanDryDaysPerMonth: number;
  };
  points: RainfallPoint[];
}
```

Um `RainfallPoint` registra:

- coordenada solicitada e centro de célula devolvido pelo ERA5;
- acumulado total de março a setembro;
- total de dias secos e média mensal;
- tamanho, início, fim e mês predominante da maior sequência seca;
- acumulados mensais.
- acumulado, dias secos, dias válidos e maior sequência seca calculados separadamente em cada
  mês, no objeto `monthlyStats`.

Os campos monetários não existem; todos os valores de precipitação estão em milímetros.

## Critérios de agregação

- qualquer valor nulo, negativo, data ausente ou sequência diária divergente interrompe o
  processamento; ausência nunca é convertida em `0 mm`;
- acumulados são arredondados para uma casa decimal;
- uma sequência seca continua enquanto `precipitation_sum < 1`;
- se a maior sequência atravessa dois meses, o mês exibido é aquele que contém mais dias da
  sequência;
- em `monthlyStats`, a sequência é recortada ao primeiro e ao último dia do próprio mês;
- a média estadual é a média aritmética simples das células, não uma ponderação por município.

Para 2026 e demais anos em curso, `isPartial` informa que setembro ainda não terminou e
`source.segments` registra até que dia cada fonte meteorológica contribuiu. Anos parciais ou
compostos recebem `quality.isComparable = false`.

O arquivo `public/data/rainfall-audit.json` registra as métricas de cada ano, alertas de fonte, a
escala absoluta sazonal e sete escalas mensais. Todas são calculadas somente com anos ERA5
completos.
