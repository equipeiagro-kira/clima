import { ClimateDashboard } from "@/components/climate-dashboard";
import type { ClimateCatalog, MapCity, RainfallAudit, RoraimaBoundary } from "@/lib/types";
import catalogData from "@/public/data/catalog.json";
import rainfallAuditData from "@/public/data/rainfall-audit.json";
import boundaryData from "@/public/data/roraima.geo.json";
import citiesData from "@/public/data/roraima-cities.json";

export default function HomePage() {
  return (
    <ClimateDashboard
      catalog={catalogData as ClimateCatalog}
      rainfallAudit={rainfallAuditData as RainfallAudit}
      boundary={boundaryData as RoraimaBoundary}
      cities={citiesData as unknown as MapCity[]}
    />
  );
}
