import type { ExpressionSpecification, RasterSourceSpecification } from "maplibre-gl";

export const OSM_RASTER_SOURCE: RasterSourceSpecification = {
  type: "raster",
  tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
  tileSize: 256,
  maxzoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};

export const SURFACE_BANDS = [
  { label: "< 100 m²", color: "#edf4d2" },
  { label: "100–200 m²", color: "#d9ef4c" },
  { label: "> 200–300 m²", color: "#e2c84d" },
  { label: "> 300–400 m²", color: "#dda646" },
  { label: "> 400–500 m²", color: "#cf6b4f" },
  { label: "> 500 m²", color: "#a63d40" },
  { label: "Sin dato", color: "#8f918b" },
] as const;

export function surfaceBandColor(value: number | null) {
  if (value == null) return "#8f918b";
  if (value < 100) return "#edf4d2";
  if (value <= 200) return "#d9ef4c";
  if (value <= 300) return "#e2c84d";
  if (value <= 400) return "#dda646";
  if (value <= 500) return "#cf6b4f";
  return "#a63d40";
}

export const SURFACE_COLOR_EXPRESSION: ExpressionSpecification = [
  "case",
  ["==", ["get", "superficie"], null], "#8f918b",
  ["<", ["to-number", ["get", "superficie"]], 100], "#edf4d2",
  ["<=", ["to-number", ["get", "superficie"]], 200], "#d9ef4c",
  ["<=", ["to-number", ["get", "superficie"]], 300], "#e2c84d",
  ["<=", ["to-number", ["get", "superficie"]], 400], "#dda646",
  ["<=", ["to-number", ["get", "superficie"]], 500], "#cf6b4f",
  "#a63d40",
];
