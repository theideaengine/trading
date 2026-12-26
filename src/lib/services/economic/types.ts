// Shared shape for macro/economic time-series across all connectors
// (FRED, World Bank, IMF, DBnomics). Normalized so the UI can render any
// source with one chart component.

export interface SeriesObservation {
  date: string; // ISO date (YYYY-MM-DD) or year ("2024")
  value: number | null;
}

export interface NormalizedSeries {
  id: string; // source-specific series id
  title: string; // human-readable label
  source: "FRED" | "World Bank" | "IMF" | "DBnomics";
  unit?: string;
  frequency?: string;
  observations: SeriesObservation[];
}
