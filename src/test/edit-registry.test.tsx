import { describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import {
  EditRegistryProvider,
  NoEditRegistry,
  useEditAll,
  useEditSlot,
  useInPage,
} from "@/features/new-booking/edit-registry";

const saved: string[] = [];

function Card({
  id,
  problem = null,
  ok = true,
}: {
  id: string;
  problem?: string | null;
  ok?: boolean;
}) {
  const [dirty, setDirty] = useState(false);
  useEditSlot(id, {
    label: id,
    dirty,
    problem: dirty ? problem : null,
    save: async () => {
      saved.push(id);
      return ok;
    },
  });
  return (
    <button type="button" onClick={() => setDirty(true)}>
      change {id}
    </button>
  );
}

let all: ReturnType<typeof useEditAll> | null = null;
function Bar() {
  all = useEditAll();
  return <p>dirty {all.dirty.length}</p>;
}

function InPage() {
  return <span>{useInPage() ? "page" : "alone"}</span>;
}

describe("«احفظ التعديلات» on the booking's page", () => {
  it("counts the changed cards and saves them one after the other", async () => {
    saved.length = 0;
    render(
      <EditRegistryProvider>
        <Card id="a" />
        <Card id="b" />
        <Bar />
      </EditRegistryProvider>,
    );
    expect(screen.getByText("dirty 0")).toBeTruthy();
    act(() => screen.getByText("change a").click());
    act(() => screen.getByText("change b").click());
    expect(screen.getByText("dirty 2")).toBeTruthy();
    let ok = false;
    await act(async () => {
      ok = await all!.saveAll();
    });
    expect(ok).toBe(true);
    expect(saved).toEqual(["a", "b"]);
  });

  it("stops at a card with something missing or a card that failed", async () => {
    saved.length = 0;
    render(
      <EditRegistryProvider>
        <Card id="x" ok={false} />
        <Card id="y" />
        <Card id="z" problem="اكتب السبب" />
        <Bar />
      </EditRegistryProvider>,
    );
    act(() => screen.getByText("change x").click());
    act(() => screen.getByText("change y").click());
    let ok = true;
    await act(async () => {
      ok = await all!.saveAll();
    });
    expect(ok).toBe(false);
    expect(saved).toEqual(["x"]);
    act(() => screen.getByText("change z").click());
    expect(all!.dirty.find((d) => d.problem)?.problem).toBe("اكتب السبب");
  });

  it("a card under NoEditRegistry (the booking's full file) saves on its own", () => {
    render(
      <EditRegistryProvider>
        <InPage />
        <NoEditRegistry>
          <InPage />
        </NoEditRegistry>
      </EditRegistryProvider>,
    );
    expect(screen.getAllByText(/page|alone/).map((e) => e.textContent)).toEqual(["page", "alone"]);
  });

  it("a second editor of the same service closing doesn't take the page card's save with it", async () => {
    saved.length = 0;
    function Twice() {
      const [dialog, setDialog] = useState(true);
      return (
        <>
          <Card id="h" />
          {dialog && <Card id="h" />}
          <button type="button" onClick={() => setDialog(false)}>
            close
          </button>
        </>
      );
    }
    render(
      <EditRegistryProvider>
        <Twice />
        <Bar />
      </EditRegistryProvider>,
    );
    act(() => screen.getByText("close").click());
    act(() => screen.getByText("change h").click());
    expect(screen.getByText("dirty 1")).toBeTruthy();
  });
});
