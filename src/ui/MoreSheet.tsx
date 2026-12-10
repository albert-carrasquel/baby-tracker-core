import { useEffect } from 'react';

interface MoreSheetProps {
  readonly onOpenHistory: () => void;
  readonly onOpenLists: () => void;
  readonly onOpenInventory: () => void;
  readonly onClose: () => void;
}

export function MoreSheet({
  onOpenHistory,
  onOpenLists,
  onOpenInventory,
  onClose,
}: MoreSheetProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="more-sheet-title"
      >
        <div className="sheet__header">
          <h2 id="more-sheet-title" className="sheet__title">
            Más opciones
          </h2>
          <button
            type="button"
            className="sheet__close"
            aria-label="Cerrar"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="more-menu">
          <button
            type="button"
            className="more-menu__item"
            onClick={() => {
              onClose();
              onOpenHistory();
            }}
          >
            <span className="more-menu__icon" aria-hidden="true">
              📊
            </span>
            <div className="more-menu__body">
              <span className="more-menu__title">Histórico y reportes</span>
              <span className="more-menu__desc">
                Consultá totales, horarios e intervalos por día o semana
              </span>
            </div>
            <span className="timeline-item__chevron" aria-hidden="true">
              ›
            </span>
          </button>

          <button
            type="button"
            className="more-menu__item"
            onClick={() => {
              onClose();
              onOpenLists();
            }}
          >
            <span className="more-menu__icon" aria-hidden="true">
              ✅
            </span>
            <div className="more-menu__body">
              <span className="more-menu__title">Listas</span>
              <span className="more-menu__desc">
                Compras del bebé y pendientes compartidos
              </span>
            </div>
            <span className="timeline-item__chevron" aria-hidden="true">
              ›
            </span>
          </button>

          <button
            type="button"
            className="more-menu__item"
            onClick={() => {
              onClose();
              onOpenInventory();
            }}
          >
            <span className="more-menu__icon" aria-hidden="true">
              📦
            </span>
            <div className="more-menu__body">
              <span className="more-menu__title">Stock</span>
              <span className="more-menu__desc">
                Pañales, fórmula y consumibles con envío rápido a Compras
              </span>
            </div>
            <span className="timeline-item__chevron" aria-hidden="true">
              ›
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
