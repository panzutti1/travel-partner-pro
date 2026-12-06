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
  /** what the card still needs typed when the page asks ONE reason (the refund account): drawn in that box */
  extra?: () => ReactNode;
  /** changes whenever `extra` must be drawn again */
  sig?: string;
};

type Registry = {
  put: (id: string, slot: { current: EditSlot }) => void;
  drop: (id: string, slot: { current: EditSlot }) => void;
  bump: () => void;
  slots: () => EditSlot[];
  version: number;
  /** ONE reason for every change, typed when «حفظ التعديلات» is pressed (the quick panel, owner 2026-12-06:
   *  «مش هقعد في كل حتة أكتب السبب»); null = each card asks its own */
  reason: { current: string } | null;
};

const Ctx = createContext<Registry | null>(null);

export function EditRegistryProvider({
  children,
  sharedReason = false,
}: {
  children: ReactNode;
  sharedReason?: boolean;
}) {
  const shared = useRef("");
  // per id the editors that hold it, newest last: when a second editor of the same service (a dialog)
  // closes, the page's own card gets the id back
  const map = useRef(new Map<string, { current: EditSlot }[]>());
  const [version, setVersion] = useState(0);
  const value = useMemo<Registry>(
    () => ({
      put: (id, slot) => {
        map.current.set(id, [...(map.current.get(id) ?? []).filter((x) => x !== slot), slot]);
        setVersion((v) => v + 1);
      },
      drop: (id, slot) => {
        const rest = (map.current.get(id) ?? []).filter((x) => x !== slot);
        if (rest.length) map.current.set(id, rest);
        else map.current.delete(id);
        setVersion((v) => v + 1);
      },
      bump: () => setVersion((v) => v + 1),
      slots: () => [...map.current.values()].map((s) => s[s.length - 1]!.current),
      version,
      reason: sharedReason ? shared : null,
    }),
    [version, sharedReason],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Inside it the cards save on their own again (the booking's full file opened under a card). */
export function NoEditRegistry({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={null}>{children}</Ctx.Provider>;
}

/** The page asks ONE reason for all the changes: a card reads it when it saves (null = it asks its own). */
export function useSharedReason(): (() => string) | null {
  const reg = useContext(Ctx);
  const r = reg?.reason ?? null;
  return r ? () => r.current.trim() : null;
}

/** The card is on the booking's page (one «احفظ التعديلات» for all), not in its own window. */
export const useInPage = () => useContext(Ctx) !== null;

/** A card offers its save to the page's button (only the card open on the page — `enabled`). */
export function useEditSlot(id: string, slot: EditSlot, enabled = true) {
  const reg = useContext(Ctx);
  const ref = useRef(slot);
  ref.current = slot;
  const on = reg !== null && enabled;
  useEffect(() => {
    if (!reg || !on) return;
    reg.put(id, ref);
    return () => reg.drop(id, ref);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, on]);
  useEffect(() => {
    if (on) reg?.bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, slot.dirty, slot.problem, slot.label, slot.sig]);
}

/** The page's button: the cards that changed, and saving them all, one after the other. */
export function useEditAll() {
  const reg = useContext(Ctx);
  const dirty = reg ? reg.slots().filter((s) => s.dirty) : [];
  return {
    dirty,
    /** true when every changed card saved */
    saveAll: async (reason?: string): Promise<boolean> => {
      if (!reg) return true;
      if (reg.reason && reason !== undefined) reg.reason.current = reason;
      for (const s of reg.slots().filter((x) => x.dirty)) {
        if (s.problem) return false;
        if (!(await s.save())) return false;
      }
      return true;
    },
  };
}
