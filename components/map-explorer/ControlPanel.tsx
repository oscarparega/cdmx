import { useEffect, useState } from "react";
import type { FilterOptions, Filters } from "./types";

type Props = { filters: Filters; onFiltersChange: (filters: Filters) => void };

export function ControlPanel({ filters, onFiltersChange }: Props) {
  const [options, setOptions] = useState<FilterOptions>({ colonias: [], usos_suelo: [] });

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/filters", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : { colonias: [], usos_suelo: [] })
      .then(setOptions)
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setOptions({ colonias: [], usos_suelo: [] });
      });
    return () => controller.abort();
  }, []);

  return (
    <aside className="control-panel">
      <p className="eyebrow">EXPLORA BENITO JUÁREZ</p>
      <h1>Registros de<br />zonificación.</h1>
      <label htmlFor="colonia">Colonia</label>
      <select id="colonia" className="field" value={filters.colonia} onChange={(event) => onFiltersChange({ ...filters, colonia: event.target.value })}>
        <option value="">Todas</option>
        {options.colonias.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
      <label htmlFor="usoSuelo">Uso de suelo</label>
      <select id="usoSuelo" className="field" value={filters.usoSuelo} onChange={(event) => onFiltersChange({ ...filters, usoSuelo: event.target.value })}>
        <option value="">Todos</option>
        {options.usos_suelo.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
      <p className="source-filter-note">Los valores se muestran exactamente como aparecen en los archivos originales.</p>
    </aside>
  );
}
