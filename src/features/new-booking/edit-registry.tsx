// «احفظ التعديلات» on the booking's page (owner 2026-12-05: «تكون نسخة طبق الأصل من صفحة إنشاء الحجز … بدل ما فيها
// احجز تقول احفظ التعديلات»): every service is open in its «إنشاء حجز» card on the page, and ONE button saves every
// card that changed. Each card keeps its own rules (reason, under the minimum → the GM, refund, back to «مستني
// المورد»…) and its own save; the page only collects them here and runs them one after the other.
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type EditSlot = {
  /** what the card is, for the list under the button («فندق X», «نقل R26-…») */
  label: string;
  /** something changed on this card */
  dirty: boolean;
  /** what stops saving it, or null */
  problem: string | null;
  /** saves the card; false = it didn't (the card shows why) */
  save: () => Promise<boolean>;
};

type Registry = {
  put: (id: string, slot: { current: EditSlot }) => void;
  drop: (id: string) => void;
  bump: () => void;
  slots: () => EditSlot[];
  version: number;
};

const Ctx = createContext<Registry | null>(null);

export function EditRegistryProvider({ children }: { children: ReactNode }) {
  const map = useRef(new Map<string, { current: EditSlot }>());
  const [version, setVersion] = useState(0);
  const value = useMemo<Registry>(
    () => ({
      put: (id, slot) => {
        map.current.set(id, slot);
        setVersion((v) => v + 1);
      },
      drop: (id) => {
        map.current.delete(id);
        setVersion((v) => v + 1);
      },
      bump: () => setVersion((v) => v + 1),
      slots: () => [...map.current.values()].map((s) => s.current),
      version,
    }),
    [version],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Inside it the cards save on their own again (the booking's full file opened under a card). */
export function NoEditRegistry({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={null}>{children}</Ctx.Provider>;
}

/** The card is on the booking's page (one «احفظ التعديلات» for all), not in its own window. */
export const useInPage = () => useContext(Ctx) !== null;

/** A card offers its save to the page's button. */
export function useEditSlot(id: string, slot: EditSlot) {
  const reg = useContext(Ctx);
  const ref = useRef(slot);
  ref.current = slot;
  useEffect(() => {
    if (!reg) return;
    reg.put(id, ref);
    return () => reg.drop(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, reg === null]);
  useEffect(() => {
    reg?.bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot.dirty, slot.problem, slot.label]);
}

/** The page's button: the cards that changed, and saving them all, one after the other. */
export function useEditAll() {
  const reg = useContext(Ctx);
  const dirty = reg ? reg.slots().filter((s) => s.dirty) : [];
  return {
    dirty,
    /** true when every changed card saved */
    saveAll: async (): Promise<boolean> => {
      if (!reg) return true;
      for (const s of reg.slots().filter((x) => x.dirty)) {
        if (s.problem) return false;
        if (!(await s.save())) return false;
      }
      return true;
    },
  };
}
