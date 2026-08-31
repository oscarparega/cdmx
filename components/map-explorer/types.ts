import type { Geometry } from "geojson";

export type Filters = { colonia: string; usoSuelo: string };
export type FilterOptions = { colonias: string[]; usos_suelo: string[] };

export type ZoneDetail = {
  fid: string;
  alcaldia: string | null;
  calle: string | null;
  no_externo: string | null;
  colonia: string | null;
  codigo_pos: string | null;
  superficie: number | null;
  uso_descri: string | null;
  densidad_d: string | null;
  niveles: number | null;
  altura: number | null;
  area_libre: number | null;
  minimo_viv: number | null;
  liga_ciuda: string | null;
  longitud: number | null;
  latitud: number | null;
  geometry: Geometry;
};

export const INITIAL_FILTERS: Filters = { colonia: "", usoSuelo: "" };
