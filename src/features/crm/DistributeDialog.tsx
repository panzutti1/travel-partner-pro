// «توزيع العملاء» (CRM redesign 2026-12-11, managers only): split a set of leads between employees in turn.
// It only calls the existing crm_assign once per employee — the server checks crm.manage, skips won leads and
// writes one «تحويل» line on each lead's history.
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Shuffle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/app/ui";
import { assignLeads, crmKeys } from "./api";
import { shareOut, sortLeads, type LeadsData } from "./model";
import { Avatar, useCrmText } from "./ui";

type Scope = "picked" | "none" | "from";

export function DistributeDialog({
  data: d,
  picked,
  onClose,
}: {
  data: LeadsData;
  picked: string[];
  onClose: () => void;
}) {
  const { tr, num } = useCrmText();
  const qc = useQueryClient();
  const [scope, setScope] = useState<Scope>(picked.length ? "picked" : "none");
  const [from, setFrom] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  const [error, setError] = useState("");

  const open = (s: string) => s !== "won" && s !== "lost";
  const ids = useMemo(() => {
    const list =
      scope === "picked"
        ? d.leads.filter((l) => picked.includes(l.id) && l.stage !== "won")
        : scope === "none"
          ? d.leads.filter((l) => !l.owner_id && open(l.stage))
          : d.leads.filter((l) => from && l.owner_id === from && open(l.stage));
    return sortLeads(list).map((l) => l.id);
  }, [d.leads, picked, scope, from]);
  const plan = useMemo(() => shareOut(ids, owners), [ids, owners]);
  const name = (id: string) => d.staff.find((s) => s.id === id)?.name ?? "";

  const run = useMutation({
    mutationFn: async () => {
      if (!ids.length) throw new Error(tr("مفيش عملاء يتوزعوا", "No leads to distribute"));
      if (!owners.length)
        throw new Error(tr("اختار موظف واحد على الأقل", "Pick at least one employee"));
      let n = 0;
      for (const [o, list] of plan) if (list.length) n += await assignLeads(list, o);
      return n;
    },
    onSuccess: (n) => {
      toast.success(tr(`اتوزع ${n} عميل`, `${n} leads distributed`));
      void qc.invalidateQueries({ queryKey: crmKeys.all });
      onClose();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : tr("تعذر التوزيع", "Could not distribute"));
      void qc.invalidateQueries({ queryKey: crmKeys.all });
    },
  });

  const scopes: [Scope, string, boolean][] = [
    [
      "picked",
      tr(`المختارين (${num(picked.length)})`, `Selected (${num(picked.length)})`),
      picked.length > 0,
    ],
    ["none", tr("المفتوحين اللي مش متوزعين", "Open and unassigned"), true],
    ["from", tr("المفتوحين بتوع موظف", "An employee's open leads"), true],
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shuffle className="size-5 text-primary" aria-hidden />
            {tr("توزيع العملاء على الموظفين", "Distribute leads")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "بالدور: أول عميل لأول موظف، التاني للتاني، وهكذا. المتابعات المتأخرة الأول.",
              "In turn: first lead to the first employee, the second to the next, and so on. Overdue follow-ups first.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-bold">
              {tr("1. مين يتوزع؟", "1. Which leads?")}
            </legend>
            {scopes.map(([k, l, ok]) => (
              <label
                key={k}
                className={cn(
                  "flex items-center gap-2 rounded-xl border p-2.5 text-sm",
                  scope === k && "border-primary bg-primary/[0.04]",
                  !ok && "opacity-50",
                )}
              >
                <input
                  type="radio"
                  name="scope"
                  disabled={!ok}
                  checked={scope === k}
                  onChange={() => setScope(k)}
                  className="accent-[var(--primary)]"
                />
                {l}
                {k === "from" && scope === "from" && (
                  <NativeSelect
                    className="ms-auto h-8 w-44"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  >
                    <option value="">{tr("اختار…", "Choose…")}</option>
                    {d.staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </label>
            ))}
            <p className="text-xs text-muted-foreground">
              {tr(`${num(ids.length)} عميل هيتوزع.`, `${num(ids.length)} leads.`)}
            </p>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-bold">{tr("2. على مين؟", "2. To whom?")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {d.staff.map((s) => {
                const on = owners.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setOwners((o) => (on ? o.filter((x) => x !== s.id) : [...o, s.id]))
                    }
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border py-1 pe-3 ps-1 text-sm",
                      on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                    )}
                  >
                    <Avatar name={s.name} className="size-6 text-[10px]" />
                    {s.name}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {owners.length > 0 && ids.length > 0 && (
            <div className="rounded-xl border bg-muted/30 p-3">
              <p className="mb-2 text-sm font-bold">{tr("3. هيتوزعوا كده", "3. Preview")}</p>
              <ul className="space-y-1.5 text-sm">
                {[...plan].map(([o, list]) => (
                  <li key={o} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Avatar name={name(o)} className="size-6 text-[10px]" />
                      {name(o)}
                    </span>
                    <b className="tabular-nums">{num(list.length)}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {error && <p className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-xl border px-4 text-sm font-semibold"
            >
              {tr("إلغاء", "Cancel")}
            </button>
            <button
              type="button"
              disabled={run.isPending || !ids.length || !owners.length}
              onClick={() => {
                setError("");
                run.mutate();
              }}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {run.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {tr("وزّع", "Distribute")}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
