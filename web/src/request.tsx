// The request form shared by hotels and offers: company + contact + phone, notes, a consent line.
// The server re-prices the request, keeps it as «طلب» (never a booking) and returns its WR number.
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { submitRequest, type SubmitResult } from "./api";
import { Link, PHONE, useLang } from "./app";
import { money, validPhone } from "./lib";

export function RequestForm({
  kind,
  slug,
  details,
  problem,
  summary,
}: {
  kind: "hotel" | "offer";
  slug: string;
  /** {hotel: …} or {offer: …}; null while the pick is not complete */
  details: () => Record<string, unknown> | null;
  /** why it can't be sent yet ("" = ready) */
  problem: string;
  summary: ReactNode;
}) {
  const { lang, t } = useLang();
  const started = useRef(Date.now());
  const [f, setF] = useState({
    company: "",
    contact: "",
    phone: "",
    email: "",
    notes: "",
    website: "",
  });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<SubmitResult | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const d = details();
    if (problem || !d)
      return setError(problem || t("كمّل اختيارك الأول", "Complete your selection first"));
    if (f.company.trim().length < 2)
      return setError(t("اكتب اسم الشركة", "Enter the company name"));
    if (f.contact.trim().length < 2)
      return setError(t("اكتب اسم المسؤول", "Enter the contact person"));
    if (!validPhone(f.phone))
      return setError(t("اكتب رقم تليفون صحيح", "Enter a valid phone number"));
    if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email))
      return setError(t("الإيميل مش صحيح", "The email is not valid"));
    if (!agree)
      return setError(
        t("علّم إنك فاهم إن ده طلب مش تأكيد", "Please confirm you understand this is a request"),
      );
    setBusy(true);
    try {
      const r = await submitRequest({
        kind,
        slug,
        lang,
        company: f.company.trim(),
        contact: f.contact.trim(),
        phone: f.phone.trim(),
        email: f.email.trim(),
        notes: f.notes.trim(),
        website: f.website,
        elapsed_ms: Date.now() - started.current,
        ...d,
      });
      setDone(r);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (x) {
      setError(
        x instanceof Error ? x.message : t("حصل خطأ، حاول تاني", "Something went wrong, try again"),
      );
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="lt-done" role="status">
        <p className="lt-h lt-done-t">{t("طلبك وصل", "Your request was received")}</p>
        <p>
          {t("رقم الطلب", "Request number")}{" "}
          <strong dir="ltr" className="lt-ref">
            {done.ref}
          </strong>
        </p>
        {done.quoted.total ? (
          <p className="lt-muted">
            {t("الإجمالي بسعر الشركات وقت الطلب:", "Total at company rates when sent:")}{" "}
            {money(done.quoted.total, done.quoted.currency, lang)}
          </p>
        ) : null}
        <p>
          {t(
            "الطلب ده مش تأكيد حجز. فريق الحجوزات هيراجع التوفر ويكلمك على الرقم اللي كتبته. احتفظ برقم الطلب لو حبيت تتابع معانا.",
            "This is not a booking confirmation yet. Our reservations team will check availability and call you on the number you gave. Keep the request number to follow up.",
          )}
        </p>
        <ol className="lt-steps">
          <li>{t("مراجعة الطلب عند فريق الحجوزات", "Our team reviews the request")}</li>
          <li>
            {t(
              "تأكيد التوفر مع الفندق أو المورد",
              "We confirm availability with the hotel or supplier",
            )}
          </li>
          <li>
            {t(
              "نكلمك بالسعر النهائي وطريقة الدفع",
              "We call you with the final price and how to pay",
            )}
          </li>
        </ol>
        <div className="lt-row">
          <Link to="/" className="lt-btn lt-ink">
            {t("ارجع للرئيسية", "Back to home")}
          </Link>
          <button type="button" className="lt-btn lt-line" onClick={() => setDone(null)}>
            {t("ابعت طلب تاني", "Send another request")}
          </button>
        </div>
      </div>
    );

  return (
    <form className="lt-form" onSubmit={submit} noValidate>
      <div className="lt-form-sum">{summary}</div>
      <p className="lt-h lt-form-t">{t("بيانات الشركة", "Company details")}</p>
      <div className="lt-grid2">
        <Field label={t("اسم الشركة *", "Company name *")}>
          <input value={f.company} onChange={set("company")} autoComplete="organization" required />
        </Field>
        <Field label={t("اسم المسؤول *", "Contact person *")}>
          <input value={f.contact} onChange={set("contact")} autoComplete="name" required />
        </Field>
        <Field label={t("رقم التليفون (واتساب) *", "Phone (WhatsApp) *")}>
          <input
            value={f.phone}
            onChange={set("phone")}
            dir="ltr"
            inputMode="tel"
            autoComplete="tel"
            required
          />
        </Field>
        <Field label={t("البريد الإلكتروني", "Email")}>
          <input
            value={f.email}
            onChange={set("email")}
            dir="ltr"
            type="email"
            autoComplete="email"
          />
        </Field>
      </div>
      <Field label={t("طلبات أو ملاحظات", "Requests or notes")}>
        <textarea rows={3} value={f.notes} onChange={set("notes")} maxLength={1000} />
      </Field>
      <div className="lt-hp" aria-hidden="true">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} />
        </label>
      </div>
      <label className="lt-check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>
          {t(
            "فاهم إن ده طلب حجز مش تأكيد، والتأكيد بيوصلني من فريق الحجوزات بعد ما يتأكدوا من التوفر.",
            "I understand this is a booking request, not a confirmation; the reservations team confirms after checking availability.",
          )}
        </span>
      </label>
      {(error || problem) && (
        <p className="lt-err" role="alert">
          {error || problem}
        </p>
      )}
      <button type="submit" className="lt-btn lt-sun lt-wide" disabled={busy}>
        {busy ? t("بيتبعت…", "Sending…") : t("ابعت الطلب", "Send request")}
      </button>
      <p className="lt-muted lt-small">
        {t("أو كلّمنا على", "Or call us on")} <span dir="ltr">{PHONE}</span>
      </p>
    </form>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="lt-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Stepper({
  value,
  onChange,
  min = 0,
  max = 50,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  label: string;
}) {
  return (
    <span className="lt-stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`− ${label}`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        −
      </button>
      <span aria-live="polite">{value}</span>
      <button
        type="button"
        aria-label={`+ ${label}`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </button>
    </span>
  );
}
