// Shared top of the hotel / offer pages and the list pages: a night band with the item's photos
// framed in the logo's arch (crossfade on pick), a full-screen viewer, and a section bar.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Crumbs, useLang } from "./app";
import { img } from "./lib";

export function DetailHero({
  crumbs,
  meta,
  title,
  lead,
  price,
  photos,
  alt,
  cta,
}: {
  crumbs: [string, string | null][];
  meta?: ReactNode;
  title: string;
  lead?: string | null | undefined;
  price?: ReactNode;
  photos: string[];
  alt: string;
  cta?: { label: string; target: string };
}) {
  const { t } = useLang();
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(false);
  const pics = photos.length ? photos : [img("lobby.jpg")];
  return (
    <section className="lx-dh">
      <div className="lx-dh-glow" aria-hidden="true" />
      <div className="lt-wrap lx-dh-in">
        <div className="lx-dh-copy">
          <Crumbs items={crumbs} />
          {meta && <div className="lx-dh-meta">{meta}</div>}
          <h1 className="lt-h lx-dh-t">{title}</h1>
          {lead && <p className="lx-dh-lead">{lead}</p>}
          <div className="lx-dh-act">
            {price && <div className="lx-dh-price">{price}</div>}
            {cta && (
              <a
                href={`#${cta.target}`}
                className="lt-btn lx-btn-sun lx-btn-lg"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(cta.target)?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                {cta.label}
              </a>
            )}
          </div>
        </div>
        <div className="lx-dh-art">
          <button
            type="button"
            className="lx-dh-arch"
            onClick={() => setOpen(true)}
            aria-label={t("كبّر الصور", "View photos")}
          >
            {pics.map((p, n) => (
              <img key={p} src={p} alt={n === i ? alt : ""} className={n === i ? "on" : ""} />
            ))}
            {pics.length > 1 && (
              <span className="lx-dh-count">
                {i + 1} / {pics.length}
              </span>
            )}
          </button>
          {pics.length > 1 && (
            <div className="lx-dh-thumbs">
              {pics.slice(0, 8).map((p, n) => (
                <button
                  key={p}
                  type="button"
                  className={n === i ? "on" : ""}
                  onClick={() => setI(n)}
                  aria-label={`${t("صورة", "Photo")} ${n + 1}`}
                >
                  <img src={p} alt="" loading="lazy" />
                </button>
              ))}
              {pics.length > 8 && (
                <button type="button" className="lx-dh-all" onClick={() => setOpen(true)}>
                  +{pics.length - 8}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {open && <Viewer pics={pics} start={i} alt={alt} onClose={(n) => (setI(n), setOpen(false))} />}
    </section>
  );
}

function Viewer({
  pics,
  start,
  alt,
  onClose,
}: {
  pics: string[];
  start: number;
  alt: string;
  onClose: (at: number) => void;
}) {
  const { lang, t } = useLang();
  const [i, setI] = useState(start);
  const step = useCallback((d: number) => setI((n) => (n + d + pics.length) % pics.length), [pics.length]);
  useEffect(() => {
    const rtl = lang === "ar";
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(i);
      if (e.key === "ArrowLeft") step(rtl ? 1 : -1);
      if (e.key === "ArrowRight") step(rtl ? -1 : 1);
    };
    window.addEventListener("keydown", on);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", on);
      document.body.style.overflow = "";
    };
  }, [i, lang, onClose, step]);
  return (
    <div className="lx-view" role="dialog" aria-modal="true" aria-label={alt}>
      <button type="button" className="lx-view-x" onClick={() => onClose(i)} aria-label={t("اقفل", "Close")}>
        ✕
      </button>
      <img src={pics[i]} alt={alt} key={pics[i]} />
      {pics.length > 1 && (
        <>
          <button type="button" className="lx-view-nav prev" onClick={() => step(-1)} aria-label={t("اللي قبلها", "Previous")}>
            ‹
          </button>
          <button type="button" className="lx-view-nav next" onClick={() => step(1)} aria-label={t("اللي بعدها", "Next")}>
            ›
          </button>
          <p className="lx-view-n">
            {i + 1} / {pics.length}
          </p>
        </>
      )}
    </div>
  );
}

/** Sticky in-page bar: one link per section that exists. */
export function SectionBar({ items }: { items: [string, string][] }) {
  const { t } = useLang();
  const [on, setOn] = useState(items[0]?.[0] ?? "");
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && setOn(e.target.id)),
      { rootMargin: "-30% 0px -60% 0px" },
    );
    items.forEach(([id]) => {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [items]);
  return (
    <nav className="lx-secbar" aria-label={t("أجزاء الصفحة", "On this page")}>
      <div className="lt-wrap lx-secbar-in">
        {items.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className={on === id ? "on" : ""}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}

/** Night banner on the list pages: the section's picture, its name and how many items it has. */
export function ListHero({
  pic,
  crumbs,
  title,
  line,
  count,
  children,
}: {
  pic: string;
  crumbs: [string, string | null][];
  title: string;
  line: string;
  count: string | null;
  children?: ReactNode;
}) {
  return (
    <section className="lx-lh">
      <img src={img(pic)} alt="" className="lx-lh-bg" />
      <div className="lt-wrap lx-lh-in">
        <Crumbs items={crumbs} />
        <h1 className="lt-h lx-lh-t">{title}</h1>
        <p className="lx-lh-line">
          {line}
          {count && <span className="lx-lh-count">{count}</span>}
        </p>
      </div>
      {children && <div className="lt-wrap lx-lh-tools">{children}</div>}
    </section>
  );
}
