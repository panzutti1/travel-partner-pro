// Phones (owner 2026-11-28: «make all the system … fit in the mobile UI»): a wide sheet becomes one card per row.
// `.vx-stack` (styles.css) hides the header under 768 px and lays each row out as a card; this hook copies every
// column's header text onto its cells as `data-label`, so each value shows its name on the card.
import { useEffect, type RefObject } from "react";

export function stackLabels(root: HTMLElement): void {
  const heads = Array.from(root.querySelectorAll("thead tr:first-child > th")).map((th) =>
    (th.textContent ?? "").trim(),
  );
  root.querySelectorAll("tbody > tr").forEach((tr) => {
    Array.from(tr.children).forEach((td, i) => {
      const l = heads[i];
      if (l && l !== "#") td.setAttribute("data-label", l);
      else td.removeAttribute("data-label");
    });
  });
}

/** Keep the labels in step with the rows (sorting, paging, filters re-render the body). */
export function useStackLabels(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    stackLabels(root);
    const mo = new MutationObserver(() => stackLabels(root));
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  });
}
