import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";

export type EnsoPhase = "el_nino" | "la_nina" | "neutral";

export interface CatalogYear {
  year: number;
  phase: EnsoPhase;
  phaseLabel: string;
  meanOni: number;
  isProvisional?: boolean;
  observedSeasons?: string[];
  seasons: Record<string, number>;
}

export interface ClimateCatalog {
  generatedAt: string;
  period: {
    label: string;
    startMonth: number;
    endMonth: number;
    dryDayThresholdMm: number;
  };
  methodology: {
    enso: string;
    rainfall: string;
  };
  sources: Array<{ name: string; url: string }>;
  availableYears: number[];
  years: CatalogYear[];
}

export type RainfallScaleMode = "absolute" | "relative";

export interface RainfallAuditYear {
  year: number;
  dataset: string;
  comparisonGroup: string;
  isComparable: boolean;
  pointCount: number;
  uniqueSourcePointCount: number;
  minimumMm: number;
  meanMm: number;
  medianMm: number;
  maximumMm: number;
  southMeanMm: number;
  centerMeanMm: number;
  northMeanMm: number;
  southMinusNorthMm: number;
  warnings: string[];
}

export interface RainfallAudit {
  generatedAt: string;
  scale: {
    comparisonGroup: string;
    dataset: string;
    period: string;
    percentiles: number[];
    stopsMm: number[];
    samplePointYears: number;
  };
  monthlyScales: Record<
    string,
    {
      comparisonGroup: string;
      dataset: string;
      period: string;
      percentiles: number[];
      stopsMm: number[];
      samplePointYears: number;
    }
  >;
  years: RainfallAuditYear[];
}

export interface RainfallMonthStats {
  accumulatedMm: number;
  dryDays: number;
  validDayCount: number;
  longestDrySpellDays: number;
  longestDrySpellStart: string;
  longestDrySpellEnd: string;
}

export interface RainfallPoint {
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
  monthlyStats: Record<string, RainfallMonthStats>;
}

export interface RainfallYear {
  year: number;
  period: {
    start: string;
    end: string;
    months: number[];
    dryDayThresholdMm: number;
    isPartial?: boolean;
    label?: string;
    lastUpdatedAt?: string;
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

export type RoraimaBoundary = FeatureCollection<Polygon | MultiPolygon>;

export interface MapCity {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  labelDx?: number;
  labelDy?: number;
  textAnchor?: "start" | "middle" | "end";
}
