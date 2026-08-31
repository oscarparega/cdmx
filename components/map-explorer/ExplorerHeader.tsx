import Link from "next/link";

type ExplorerHeaderProps = {
  onOpenMethodology: () => void;
};

export function ExplorerHeader({ onOpenMethodology }: ExplorerHeaderProps) {
  return (
    <header className="app-header">
      <Link className="brand" href="/">
        Punto<span>Casa</span>
      </Link>
      <div className="dataset-pill">
        <i /> Catastro + uso de suelo
      </div>
      <button className="about-button" onClick={onOpenMethodology}>
        Metodología
      </button>
    </header>
  );
}
