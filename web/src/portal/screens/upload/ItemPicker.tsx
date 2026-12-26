import type { DocumentRequestItem } from '../../api/types';
import { STR } from '../../strings';

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('pt-BR');
}

/**
 * Lista dos documentos pedidos (radio): o cliente vê o que falta, o que já foi e o motivo de recusa, em vez de um
 * <select> que esconde o estado. Status/obrigatoriedade vêm da API; aqui só apresentação.
 */
export function ItemPicker({ items, value, onChange, disabled }: { items: DocumentRequestItem[]; value?: string; onChange?: (id: string) => void; disabled?: boolean }) {
  return (
    <fieldset className="pj-portal__items" disabled={disabled}>
      <legend className="pj-portal__label">{STR.uploadItemsLegend}</legend>
      {items.map((i) => {
        const hid = `pj-item-${i.id}-help`;
        return (
          <label key={i.id} className={`pj-portal__item${i.id === value ? ' pj-portal__item--selected' : ''}`} data-status={i.status}>
            <input type="radio" name="pj-item" value={i.id} checked={i.id === value} onChange={() => onChange?.(i.id)} aria-describedby={hid} />
            <span className="pj-portal__item-body">
              <span className="pj-portal__label">{i.name}</span>
              <span id={hid} className="pj-portal__caption">
                {STR.uploadItemStatus[i.status] ?? i.status} · {i.isRequired ? STR.uploadItemRequired : STR.uploadItemOptional}
                {i.dueAt ? ` · ${STR.uploadItemDue(fmtDate(i.dueAt))}` : ''}
                {i.rejectionReason ? `. ${STR.itemRejectedReason(i.rejectionReason)}` : ''}
                {i.instructions ? `. ${i.instructions}` : ''}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
