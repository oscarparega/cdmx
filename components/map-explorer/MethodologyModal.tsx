type Props = { onClose: () => void };

export function MethodologyModal({ onClose }: Props) {
  return (
    <div className="modal-wrap" role="dialog" aria-modal="true">
      <section className="modal">
        <button className="modal-close" onClick={onClose} aria-label="Cerrar metodología">×</button>
        <p className="eyebrow">DATOS ORIGINALES</p>
        <h2>Un registro de zona por polígono.</h2>
        <p>Cada polígono conserva como registro principal la fila de zonificación que mejor coincide con sus registros catastrales. Cuando hay otras filas dentro del mismo polígono, se conservan como registros adicionales.</p>
        <p className="source-note">La comparación de dirección se usa solamente para elegir el registro principal durante la importación. No se almacena una puntuación ni se generan campos de negocio.</p>
        <a href="https://sig.cdmx.gob.mx/datos/descarga" target="_blank" rel="noreferrer">Fuente oficial CDMX ↗</a>
      </section>
    </div>
  );
}
