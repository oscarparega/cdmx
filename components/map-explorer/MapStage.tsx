import type { RefObject } from "react";
import { SURFACE_BANDS } from "./config";
import { numberFormatter } from "./formatters";

type Props = { containerRef: RefObject<HTMLDivElement | null>; count: number; status: string };

export function MapStage({ containerRef, count, status }: Props) {
  return (
    <div className="map-stage">
      <div ref={containerRef} className="real-map" />
      <div className="map-status"><strong>{numberFormatter.format(count)}</strong><span>{status}</span></div>
      <div className="map-legend" aria-label="Superficie del registro principal">
        <strong>Superficie</strong>
        {SURFACE_BANDS.map((band) => <span key={band.label}><i style={{ background: band.color }} />{band.label}</span>)}
      </div>
    </div>
  );
}
