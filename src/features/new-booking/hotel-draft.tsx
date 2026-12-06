// The hotel's changes in the quick panel are typed in small dialogs, not in the big card (owner 2026-12-06: «كل
// حاجات التعديلات … تتفتح تاب صغيرة»), and saved together by «حفظ التعديلات» with ONE reason. The big card
// («عدّل الفندق», `GroupEditor`) stays mounted out of sight and keeps the draft — its rules, quotes, minimum, GM
// and save are the booking page's — and offers it here: the dialogs read and change the very same lines.
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ExternalHotelLine, HotelLine } from "./model";

export type DraftLine = HotelLine | ExternalHotelLine;

export type HotelDraft = {
  /** the periods' reservations, in the order of `lines` / `start` */
  ids: string[];
  start: DraftLine[];
  lines: DraftLine[];
  /** periods added, not booked yet */
  fresh: DraftLine[];
  setLine: (id: string, fn: (l: DraftLine) => DraftLine) => void;
  addPeriod: (make: (last: DraftLine, main: DraftLine) => DraftLine) => void;
  dropFresh: (key: number) => void;
  /** drop every change of this hotel */
  reset: () => void;
  problem: string | null;
};

type Reg = {
  put: (d: { current: HotelDraft }) => void;
  drop: (d: { current: HotelDraft }) => void;
  bump: () => void;
  all: () => HotelDraft[];
  version: number;
};

const Ctx = createContext<Reg | null>(null);

export function HotelDraftProvider({ children }: { children: ReactNode }) {
  const set = useRef(new Set<{ current: HotelDraft }>());
  const [version, setVersion] = useState(0);
  const value = useMemo<Reg>(
    () => ({
      put: (d) => {
        set.current.add(d);
        setVersion((v) => v + 1);
      },
      drop: (d) => {
        set.current.delete(d);
        setVersion((v) => v + 1);
      },
      bump: () => setVersion((v) => v + 1),
      all: () => [...set.current].map((d) => d.current),
      version,
    }),
    [version],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The big card offers its draft (only under the quick panel's provider). */
export function useOfferHotelDraft(draft: HotelDraft, sig: string) {
  const reg = useContext(Ctx);
  const ref = useRef(draft);
  ref.current = draft;
  useEffect(() => {
    if (!reg) return;
    reg.put(ref);
    return () => reg.drop(ref);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reg === null]);
  useEffect(() => {
    reg?.bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
}

/** The draft holding this reservation (any of its periods), or null while the card isn't there. */
export function useHotelDraft(id: string): HotelDraft | null {
  const reg = useContext(Ctx);
  return reg?.all().find((d) => d.ids.includes(id)) ?? null;
}

/** The quick panel draws its hotel with dialogs (the big card is out of sight). */
export const useDraftHost = () => useContext(Ctx) !== null;
