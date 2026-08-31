"use client";

import { useState } from "react";
import { ControlPanel } from "./map-explorer/ControlPanel";
import { ExplorerHeader } from "./map-explorer/ExplorerHeader";
import { MapStage } from "./map-explorer/MapStage";
import { MethodologyModal } from "./map-explorer/MethodologyModal";
import { ParcelDetailPanel } from "./map-explorer/ParcelDetailPanel";
import { INITIAL_FILTERS, type ZoneDetail } from "./map-explorer/types";
import { useParcelMap } from "./map-explorer/useParcelMap";

export default function MapExplorer() {
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [selectedZone, setSelectedZone] = useState<ZoneDetail | null>(null);
  const [isMethodologyOpen, setIsMethodologyOpen] = useState(false);
  const { containerRef, count, status, clearSelection } = useParcelMap({ filters, onZoneSelect: setSelectedZone });

  function closeDetail() { setSelectedZone(null); clearSelection(); }

  return (
    <main className="app-shell">
      <ExplorerHeader onOpenMethodology={() => setIsMethodologyOpen(true)} />
      <section className="map-workspace">
        <ControlPanel filters={filters} onFiltersChange={setFilters} />
        <MapStage containerRef={containerRef} count={count} status={status} />
        <ParcelDetailPanel zone={selectedZone} onClose={closeDetail} />
      </section>
      {isMethodologyOpen && <MethodologyModal onClose={() => setIsMethodologyOpen(false)} />}
    </main>
  );
}
