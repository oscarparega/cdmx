"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Parcel = [number, number, number, number, number, number, number, number, string, string, string];
type Summary = [string, number, number, number, number, number, number];
type DataFile = {
  meta: { year: number; parcels: number; accounts: number; colonies: number; bounds: [number, number, number, number] };
  colonies: string[];
  summaries: Summary[];
  parcels: Parcel[];
};
type Priority = "balance" | "value" | "newer" | "space";

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
const integer = new Intl.NumberFormat("es-MX");
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const pretty = (value: string) => value.toLocaleLowerCase("es-MX").replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());

function score(summary: Summary, priority: Priority) {
  const value = clamp(1 - (summary[6] - 2500) / 8000, 0, 1);
  const newer = clamp((summary[5] - 1950) / 65, 0, 1);
  const space = clamp((summary[4] - 50) / 170, 0, 1);
  const result = priority === "value" ? value : priority === "newer" ? newer : priority === "space" ? space : value * .45 + newer * .3 + space * .25;
  return Math.round(45 + result * 50);
}

function utmToLatLon(easting: number, northing: number) {
  const a = 6378137, ecc = .00669438, k = .9996;
  const x = easting - 500000, m = northing / k, mu = m / (a * (1 - ecc / 4 - 3 * ecc ** 2 / 64 - 5 * ecc ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - ecc)) / (1 + Math.sqrt(1 - ecc));
  const j1 = 3 * e1 / 2 - 27 * e1 ** 3 / 32, j2 = 21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32, j3 = 151 * e1 ** 3 / 96, j4 = 1097 * e1 ** 4 / 512;
  const fp = mu + j1 * Math.sin(2 * mu) + j2 * Math.sin(4 * mu) + j3 * Math.sin(6 * mu) + j4 * Math.sin(8 * mu);
  const e2 = ecc / (1 - ecc), c1 = e2 * Math.cos(fp) ** 2, t1 = Math.tan(fp) ** 2, n1 = a / Math.sqrt(1 - ecc * Math.sin(fp) ** 2), r1 = a * (1 - ecc) / (1 - ecc * Math.sin(fp) ** 2) ** 1.5, d = x / (n1 * k);
  const lat = fp - (n1 * Math.tan(fp) / r1) * (d ** 2 / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * e2) * d ** 4 / 24 + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * e2 - 3 * c1 ** 2) * d ** 6 / 720);
  const lon = (-99 * Math.PI / 180) + (d - (1 + 2 * t1 + c1) * d ** 3 / 6 + (5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * e2 + 24 * t1 ** 2) * d ** 5 / 120) / Math.cos(fp);
  return [lat * 180 / Math.PI, lon * 180 / Math.PI];
}

function DataMap({ parcels, selected, onSelect }: { parcels: Parcel[]; selected: Parcel | null; onSelect: (parcel: Parcel) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ width: 0, height: 0 });

  const draw = useCallback(() => {
    const element = canvas.current;
    if (!element) return;
    const rect = element.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(rect.width * ratio), pixelHeight = Math.round(rect.height * ratio);
    if (element.width !== pixelWidth || element.height !== pixelHeight) { element.width = pixelWidth; element.height = pixelHeight; }
    size.current = { width: rect.width, height: rect.height };
    const ctx = element.getContext("2d"); if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = "#dfe1d5"; ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.strokeStyle = "rgba(255,255,255,.62)"; ctx.lineWidth = 7;
    for (let i = -rect.height; i < rect.width; i += 92) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + rect.height * .65, rect.height); ctx.stroke(); }
    const pad = 18, width = rect.width - pad * 2, height = rect.height - pad * 2;
    for (const parcel of parcels) {
      const t = clamp((parcel[6] - 3000) / 7500, 0, 1);
      ctx.fillStyle = t > .72 ? "#df6333" : t > .42 ? "#d9c83f" : "#789452";
      ctx.globalAlpha = parcels.length > 25000 ? .55 : .76;
      ctx.fillRect(pad + parcel[0] * width - 1.3, pad + parcel[1] * height - 1.3, 2.6, 2.6);
    }
    ctx.globalAlpha = 1;
    if (selected) { const x = pad + selected[0] * width, y = pad + selected[1] * height; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fillStyle = "#fffef9"; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = "#17251f"; ctx.stroke(); }
  }, [parcels, selected]);

  useEffect(() => { draw(); window.addEventListener("resize", draw); return () => window.removeEventListener("resize", draw); }, [draw]);

  function click(event: React.MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect(), pad = 18, width = rect.width - pad * 2, height = rect.height - pad * 2;
    let winner: Parcel | null = null, distance = 18 ** 2;
    for (const parcel of parcels) { const dx = pad + parcel[0] * width - (event.clientX - rect.left), dy = pad + parcel[1] * height - (event.clientY - rect.top), next = dx * dx + dy * dy; if (next < distance) { distance = next; winner = parcel; } }
    if (winner) onSelect(winner);
  }

  return <canvas ref={canvas} onClick={click} aria-label={`Mapa con ${integer.format(parcels.length)} predios. Selecciona un punto para ver detalles.`} />;
}

export default function Home() {
  const [data, setData] = useState<DataFile | null>(null);
  const [colony, setColony] = useState("all");
  const [search, setSearch] = useState("");
  const [minArea, setMinArea] = useState(40);
  const [maxArea, setMaxArea] = useState(300);
  const [age, setAge] = useState("all");
  const [priority, setPriority] = useState<Priority>("balance");
  const [selected, setSelected] = useState<Parcel | null>(null);
  const [about, setAbout] = useState(false);

  useEffect(() => { fetch("/data/parcels.json").then((response) => response.json()).then(setData); }, []);

  const filtered = useMemo(() => {
    if (!data) return [];
    const term = search.trim().toLocaleLowerCase("es-MX");
    return data.parcels.filter((p) => {
      const years = p[5] ? 2021 - p[5] : 999;
      const ageMatch = age === "all" || (age === "new" && years <= 20) || (age === "mid" && years > 20 && years <= 40) || (age === "old" && years > 40);
      return (colony === "all" || p[2] === Number(colony)) && p[4] >= minArea && p[4] <= maxArea && ageMatch && (!term || `${p[8]} ${p[9]}`.toLocaleLowerCase("es-MX").includes(term));
    });
  }, [data, colony, search, minArea, maxArea, age]);

  const rankings = useMemo(() => data ? [...data.summaries].filter((s) => s[1] >= 75).sort((a, b) => score(b, priority) - score(a, priority)).slice(0, 5) : [], [data, priority]);
  const selectedColony = selected && data ? data.colonies[selected[2]] : "";
  const selectedCoords = selected && data ? (() => { const [xmin, ymin, xmax, ymax] = data.meta.bounds; return utmToLatLon(xmin + selected[0] * (xmax - xmin), ymax - selected[1] * (ymax - ymin)); })() : null;

  function chooseSummary(summary: Summary) { if (!data) return; setColony(String(data.colonies.indexOf(summary[0]))); setSelected(null); document.querySelector(".map-panel")?.scrollIntoView({ behavior: "smooth", block: "center" }); }
  function reset() { setColony("all"); setSearch(""); setMinArea(40); setMaxArea(300); setAge("all"); setSelected(null); }

  return (
    <main>
      <header className="topbar"><a className="brand" href="#">Punto<span>Casa</span></a><div className="dataset-pill"><i /> Catastro CDMX · 2021</div><button className="about-button" onClick={() => setAbout(true)}>Acerca de los datos</button></header>
      <section className="hero"><div><p className="eyebrow">DECIDE CON CONTEXTO, NO CON CORAZONADAS</p><h1>Encuentra tu lugar<br />en Benito Juárez.</h1></div><p className="intro">Explora {data ? integer.format(data.meta.parcels) : "45,377"} predios y compara colonias a partir de superficie, antigüedad y valor catastral del suelo.</p></section>

      <section className="workspace">
        <aside className="filters">
          <div className="section-title"><span>01</span> Qué estás buscando</div>
          <label htmlFor="search">Calle o código postal</label><input id="search" className="field" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ej. Amores o 03100" />
          <label htmlFor="colony">Colonia</label><select id="colony" className="field" value={colony} onChange={(e) => { setColony(e.target.value); setSelected(null); }}><option value="all">Todas las colonias</option>{data?.colonies.map((name, i) => <option value={i} key={name}>{pretty(name)}</option>)}</select>
          <label>Superficie construida</label><div className="range-values"><span>{minArea} m²</span><span>{maxArea >= 300 ? "300+" : maxArea} m²</span></div><input aria-label="Superficie mínima" type="range" min="0" max="300" step="10" value={minArea} onChange={(e) => setMinArea(Math.min(Number(e.target.value), maxArea - 10))} /><input aria-label="Superficie máxima" type="range" min="10" max="300" step="10" value={maxArea} onChange={(e) => setMaxArea(Math.max(Number(e.target.value), minArea + 10))} />
          <label>Antigüedad en 2021</label><div className="chips"><button className={age === "all" ? "active" : ""} onClick={() => setAge("all")}>Cualquiera</button><button className={age === "new" ? "active" : ""} onClick={() => setAge("new")}>0–20</button><button className={age === "mid" ? "active" : ""} onClick={() => setAge("mid")}>21–40</button><button className={age === "old" ? "active" : ""} onClick={() => setAge("old")}>40+</button></div>
          <button className="reset" onClick={reset}>Limpiar filtros</button>
          <div className="notice"><strong>Una brújula, no una tasación.</strong> El valor catastral sirve para comparar zonas; no representa el precio de venta.</div>
        </aside>

        <div className="map-panel">
          {data ? <DataMap parcels={filtered} selected={selected} onSelect={setSelected} /> : <div className="loading">Preparando el mapa…</div>}
          <div className="map-key"><span><i className="low" /> Menor valor de suelo</span><span><i className="high" /> Mayor valor</span></div>
          <div className="map-count"><strong>{integer.format(filtered.length)}</strong><span>predios visibles</span></div>
          {filtered.length === 0 && data && <div className="empty"><strong>Sin coincidencias</strong><button onClick={reset}>Restablecer filtros</button></div>}
        </div>

        <aside className="ranking">
          {selected ? <>
            <button className="back" onClick={() => setSelected(null)}>← Volver al ranking</button>
            <div className="parcel-card"><p className="eyebrow">PREDIO SELECCIONADO</p><h2>{pretty(selected[8])}</h2><p>{pretty(selectedColony)} · C.P. {selected[9]}</p><dl><div><dt>Construcción típica</dt><dd>{integer.format(selected[4])} m²</dd></div><div><dt>Antigüedad</dt><dd>{selected[5] ? `${2021 - selected[5]} años` : "Sin dato"}</dd></div><div><dt>Valor unitario suelo</dt><dd>{pesos.format(selected[6])}/m²</dd></div><div><dt>Cuentas en el predio</dt><dd>{integer.format(selected[7])}</dd></div></dl><small>Las superficies y el año son medianas de las cuentas vinculadas a esta geometría.</small>{selectedCoords && <a className="map-link" href={`https://www.google.com/maps?q=${selectedCoords[0]},${selectedCoords[1]}`} target="_blank" rel="noreferrer">Abrir ubicación aproximada ↗</a>}</div>
          </> : <>
            <div className="section-title"><span>02</span> Colonias destacadas</div>
            <label htmlFor="priority">Prioriza</label><select id="priority" className="field priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}><option value="balance">Balance general</option><option value="value">Menor valor de suelo</option><option value="newer">Construcción más reciente</option><option value="space">Mayor superficie</option></select>
            <p className="ranking-copy">Una señal comparativa creada con medianas catastrales; selecciona una colonia para verla en el mapa.</p>
            {rankings.map((item, index) => <button className="rank-row" key={item[0]} onClick={() => chooseSummary(item)}><span className="rank">0{index + 1}</span><span className="rank-main"><strong>{pretty(item[0])}</strong><small>{pesos.format(item[6])}/m² · {integer.format(item[4])} m²</small></span><span className="score">{score(item, priority)}</span></button>)}
          </>}
        </aside>
      </section>

      <section className="method"><p className="eyebrow">CÓMO LEER ESTE EXPLORADOR</p><div><strong>1.</strong><span>Filtra por lo que cabe en tu búsqueda.</span></div><div><strong>2.</strong><span>Compara colonias con la misma métrica.</span></div><div><strong>3.</strong><span>Verifica precio, uso y estado con fuentes actuales.</span></div></section>

      {about && <div className="modal-wrap" role="dialog" aria-modal="true" aria-labelledby="about-title" onMouseDown={() => setAbout(false)}><section className="modal" onMouseDown={(e) => e.stopPropagation()}><button className="modal-close" onClick={() => setAbout(false)} aria-label="Cerrar">×</button><p className="eyebrow">METODOLOGÍA</p><h2 id="about-title">Qué puede decirte este mapa — y qué no.</h2><p>La fuente es el conjunto <strong>Catastro 2021 de Benito Juárez</strong> publicado por el Sistema Abierto de Información Geográfica de la Ciudad de México. Contiene {data ? integer.format(data.meta.accounts) : "216,309"} cuentas agrupadas en {data ? integer.format(data.meta.parcels) : "45,377"} geometrías de predio.</p><p>El ranking usa medianas de superficie construida, año de construcción y valor unitario del suelo. No incorpora precio de oferta, estado físico, uso de suelo, riesgo sísmico, ruido, seguridad, movilidad, mantenimiento ni situación jurídica.</p><p className="source-note">Úsalo para formular mejores preguntas y reducir zonas de búsqueda; confirma cualquier decisión con datos vigentes, visita física, peritaje y revisión legal.</p><a href="https://sig.cdmx.gob.mx/datos/descarga" target="_blank" rel="noreferrer">Consultar fuente oficial ↗</a></section></div>}
    </main>
  );
}
