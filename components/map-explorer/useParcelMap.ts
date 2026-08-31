import { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { OSM_RASTER_SOURCE, SURFACE_COLOR_EXPRESSION } from "./config";
import type { Filters, ZoneDetail } from "./types";

maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

type Options = { filters: Filters; onZoneSelect: (zone: ZoneDetail) => void };

export function useParcelMap({ filters, onZoneSelect }: Options) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const requestVersionRef = useRef(0);
  const loadDataRef = useRef<() => void>(() => {});
  const onZoneSelectRef = useRef(onZoneSelect);
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState("Conectando con la base de datos…");

  useEffect(() => { onZoneSelectRef.current = onZoneSelect; }, [onZoneSelect]);

  const loadData = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !map.getSource("clusters") || !map.getSource("parcels")) return;
    const version = ++requestVersionRef.current;
    const bounds = map.getBounds();
    const zoom = map.getZoom();
    const query = new URLSearchParams({
      bbox: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(","),
      zoom: String(zoom),
    });
    if (filters.colonia) query.set("colonia", filters.colonia);
    if (filters.usoSuelo) query.set("usoSuelo", filters.usoSuelo);
    const clustersVisible = zoom < 14;
    try {
      const response = await fetch(`${clustersVisible ? "/api/map/clusters" : "/api/map/parcels"}?${query}`);
      if (!response.ok) {
        const body = await response.json() as { error?: string };
        throw new Error(body.error ?? "No fue posible leer el mapa");
      }
      const data = await response.json();
      if (version !== requestVersionRef.current) return;
      (map.getSource(clustersVisible ? "clusters" : "parcels") as GeoJSONSource).setData(data);
      (map.getSource(clustersVisible ? "parcels" : "clusters") as GeoJSONSource).setData({ type: "FeatureCollection", features: [] });
      setCount(data.features.length);
      setStatus(clustersVisible ? "Agrupaciones visibles" : "Registros visibles");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Error de conexión");
    }
  }, [filters]);

  useEffect(() => { loadDataRef.current = () => { void loadData(); }; }, [loadData]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#eef0eb" } }] },
      center: [-99.161, 19.382], zoom: 12.4, attributionControl: { compact: true },
    });
    mapRef.current = map;
    const refresh = () => loadDataRef.current();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.on("error", (event) => console.error("MapLibre:", event.error));
    map.on("load", () => {
      map.addSource("osm", OSM_RASTER_SOURCE);
      map.addLayer({ id: "osm", type: "raster", source: "osm", paint: { "raster-opacity": 0.72 } });
      map.addSource("clusters", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addSource("parcels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addSource("selected", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "cluster-circles", type: "circle", source: "clusters", paint: { "circle-radius": ["interpolate", ["linear"], ["get", "count"], 1, 5, 100, 12, 500, 22], "circle-color": "#d9ef4c", "circle-stroke-color": "#17251f", "circle-stroke-width": 1.2, "circle-opacity": 0.88 } });
      map.addLayer({ id: "cluster-count", type: "symbol", source: "clusters", layout: { "text-field": ["to-string", ["get", "count"]], "text-size": 10 }, paint: { "text-color": "#17251f" } });
      map.addLayer({ id: "parcel-fill", type: "fill", source: "parcels", paint: { "fill-color": SURFACE_COLOR_EXPRESSION, "fill-opacity": 0.72, "fill-outline-color": "#fffef9" } });
      map.addLayer({ id: "selected-line", type: "line", source: "selected", paint: { "line-color": "#17251f", "line-width": 4 } });
      refresh();
    });
    map.on("moveend", refresh);
    map.on("click", "cluster-circles", (event) => {
      const feature = event.features?.[0];
      if (feature?.geometry.type === "Point") map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: Math.min(map.getZoom() + 2, 14.5) });
    });
    map.on("click", "parcel-fill", async (event) => {
      const fid = event.features?.[0]?.properties?.fid;
      if (!fid) return;
      const response = await fetch(`/api/zones/${encodeURIComponent(fid)}`);
      if (!response.ok) return;
      const zone = await response.json() as ZoneDetail;
      onZoneSelectRef.current(zone);
      (map.getSource("selected") as GeoJSONSource).setData({ type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: zone.geometry }] });
    });
    map.on("mouseenter", "parcel-fill", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "parcel-fill", () => { map.getCanvas().style.cursor = ""; });
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);
  const clearSelection = useCallback(() => {
    const map = mapRef.current;
    if (map?.getSource("selected")) (map.getSource("selected") as GeoJSONSource).setData({ type: "FeatureCollection", features: [] });
  }, []);
  return { containerRef, count, status, clearSelection };
}
