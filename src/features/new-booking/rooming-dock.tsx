// «كل الحجوزات» quick panel (owner 2026-12-06): a hotel card's «شيت التسكين» is drawn in the panel's
// «التسكين» part instead of inside the hotel card. The card keeps the sheet's state (and its save in
// «حفظ التعديلات»); only where it is drawn changes. Outside the panel there is no dock: drawn in place.
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type RoomingDockValue = { el: HTMLElement; open: () => void };

export const RoomingDock = createContext<RoomingDockValue | null>(null);

export function DockedSheet({ title, children }: { title: string; children: ReactNode }) {
  const dock = useContext(RoomingDock);
  if (!dock) return <>{children}</>;
  return (
    <>
      <button
        type="button"
        className="self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
        onClick={dock.open}
      >
        شيت التسكين في «التسكين» ←
      </button>
      {createPortal(
        <section className="ws-dock-card" aria-label={`شيت تسكين ${title}`}>
          {title && <b className="ws-dock-title">{title}</b>}
          {children}
        </section>,
        dock.el,
      )}
    </>
  );
}
