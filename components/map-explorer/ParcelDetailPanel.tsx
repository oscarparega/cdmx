import { sourceValue } from "./formatters";
import type { ZoneDetail } from "./types";

type Props = { zone: ZoneDetail | null; onClose: () => void };
const fields: Array<[keyof ZoneDetail, string, string?]> = [
  ["alcaldia", "alcaldia"], ["calle", "calle"], ["no_externo", "no_externo"],
  ["colonia", "colonia"], ["codigo_pos", "codigo_pos"], ["superficie", "superficie", "m²"],
  ["uso_descri", "uso_descri"], ["densidad_d", "densidad_d"], ["niveles", "niveles"],
  ["altura", "altura"], ["area_libre", "area_libre"], ["minimo_viv", "minimo_viv"],
  ["longitud", "longitud"], ["latitud", "latitud"],
];

export function ParcelDetailPanel({ zone, onClose }: Props) {
  return (
    <aside className={`detail-panel ${zone ? "open" : ""}`}>
      {zone ? <>
        <button className="back" onClick={onClose}>← Cerrar registro</button>
        <p className="eyebrow">ZONE RECORD · FID {zone.fid}</p>
        <h2>{zone.calle ?? "Registro sin calle"}{zone.no_externo ? ` ${zone.no_externo}` : ""}</h2>
        <dl className="source-fields">
          {fields.map(([key, label, suffix]) => <div key={key}><dt>{label}</dt><dd>{sourceValue(zone[key] as string | number | null)}{zone[key] != null && suffix ? ` ${suffix}` : ""}</dd></div>)}
          <div><dt>liga_ciuda</dt><dd>{zone.liga_ciuda ? <a href={zone.liga_ciuda} target="_blank" rel="noreferrer">{zone.liga_ciuda} ↗</a> : "—"}</dd></div>
        </dl>
      </> : <div className="empty-detail">
        <span>ZONE RECORD</span>
        <h2>Selecciona un polígono.</h2>
        <p>El panel mostrará únicamente los campos originales del registro de zonificación principal.</p>
      </div>}
    </aside>
  );
}
