// Sidebar brand: the buying company's logo and name, with the product mark under it.
import { Logo, LogoMark } from "@/components/brand/Logo";
import { isDefaultBrand, logoUrl, useCompany } from "./api";

export function CompanyBrand({ compact = false }: { compact?: boolean }) {
  const c = useCompany();
  const logo = logoUrl(c.logo_path);
  if (compact) {
    if (logo)
      return (
        <img
          src={logo}
          alt={c.name}
          title={c.name}
          className="size-10 rounded-xl border bg-white object-contain p-0.5"
        />
      );
    if (isDefaultBrand(c)) return <LogoMark size={40} />;
    return (
      <div
        title={c.name}
        className="grid size-10 place-items-center rounded-xl text-lg font-bold text-white"
        style={{ background: c.brand_color }}
      >
        {c.name.trim().charAt(0)}
      </div>
    );
  }
  if (isDefaultBrand(c)) return <Logo subtitle={false} />;
  return (
    <div>
      <div className="flex items-center gap-3">
        {logo ? (
          <img
            src={logo}
            alt=""
            className="size-10 shrink-0 rounded-xl border bg-white object-contain p-0.5"
          />
        ) : (
          <div
            className="flex size-10 shrink-0 items-center justify-center rounded-xl text-lg font-bold text-white"
            style={{ background: c.brand_color }}
          >
            {c.name.trim().charAt(0)}
          </div>
        )}
        <div className="min-w-0 truncate text-[1.05rem] font-semibold">{c.name}</div>
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-[0.68rem] text-muted-foreground">
        <LogoMark size={13} /> <span dir="ltr">Powered by Valley X</span>
      </div>
    </div>
  );
}
