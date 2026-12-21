// Arabic (RTL, default) / English (LTR). The choice is kept on the device (lt.corp.lang).
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "ar" | "en";
const W = {
  portal: ["بوابة الشركات", "B2B Partner Portal"],
  home: ["الرئيسية", "Home"],
  rates: ["أسعار الفنادق", "Hotel rates"],
  support: ["دعم الشركات", "Corporate support"],
  heroTitle: ["أسعار الفنادق الحصرية للشركات", "Exclusive hotel rates for companies"],
  heroSub: [
    "أفضل الأسعار التعاقدية لأهم الوجهات السياحية في مصر",
    "The best contract rates for Egypt's top destinations",
  ],
  allDest: ["كل الوجهات", "All destinations"],
  destination: ["الوجهة", "Destination"],
  hotel: ["الفندق", "Hotel"],
  allHotels: ["جميع الفنادق", "All hotels"],
  search: ["بحث", "Search"],
  exportingPdf: ["جاري تجهيز الملف…", "Preparing PDF…"],
  exportPdfError: ["تعذّر تجهيز الـPDF. جرّب تاني.", "Could not export the PDF. Try again."],
  found: ["تم العثور على", "Found"],
  hotelsIn: ["فنادق في", "hotels in"],
  hotelsWord: ["فنادق", "hotels"],
  sort: ["ترتيب حسب", "Sort by"],
  sortPop: ["الأكثر طلبًا", "Most requested"],
  sortLow: ["الأقل سعرًا", "Lowest price"],
  sortHigh: ["الأعلى سعرًا", "Highest price"],
  sortStars: ["النجوم", "Stars"],
  details: ["تفاصيل الفندق", "Hotel details"],
  noRates: ["مفيش أسعار متاحة دلوقتي.", "No rates are available right now."],
  noHotels: ["مفيش فنادق منشورة دلوقتي.", "No hotels published right now."],
  hidden: ["فنادق مالهاش أسعار متاحة", "hotels have no available rates"],
  contractRates: ["الأسعار التعاقدية", "Contract rates"],
  hotelInfo: ["معلومات الفندق", "Hotel information"],
  childPolicy: ["سياسات الأطفال", "Child policy"],
  gallery: ["معرض الصور", "Gallery"],
  previousPhoto: ["الصورة السابقة", "Previous photo"],
  nextPhoto: ["الصورة التالية", "Next photo"],
  photoNumber: ["صورة", "Photo"],
  period: ["الفترة", "Period"],
  periodCount: ["فترة", "rate periods"],
  scrollPeriods: ["مرّر لعرض باقي الفترات", "Scroll for more periods"],
  notes: ["ملاحظات", "Notes"],
  extraCharges: ["رسوم إضافية", "Additional charges"],
  important: ["ملاحظات مهمة", "Important notes"],
  amenities: ["المرافق", "Amenities"],
  meal: ["نظام الإقامة", "Meal plan"],
  sgl: ["غرفة مفردة", "Single"],
  dbl: ["غرفة مزدوجة", "Double"],
  tpl: ["غرفة ثلاثية", "Triple"],
  quad: ["غرفة رباعية", "Quad"],
  weekend: ["إضافة نهاية الأسبوع", "Weekend supplement"],
  holiday: ["إضافة المواسم والأعياد", "Holiday supplement"],
  toPrint: ["طباعة / PDF", "Print / PDF"],
  back: ["رجوع للنتائج", "Back to results"],
  perNight: ["الأسعار حسب الفترة", "Rates by period"],
  upcoming: ["تبدأ", "starts"],
  notFound: [
    "الصفحة دي مش موجودة أو الفندق مش متاح دلوقتي.",
    "This page doesn't exist or the hotel isn't available now.",
  ],
  loading: ["بيحمّل…", "Loading…"],
  error: ["حصلت مشكلة في التحميل — جرّب تاني.", "Couldn't load — please try again."],
  checkIn: ["الدخول", "Check-in"],
  checkOut: ["الخروج", "Check-out"],
  welcome: ["مرحبًا بشركاء لوكيشن ترافيل", "Welcome, Location Travel partners"],
  roomLabel: ["الغرفة", "Room"],
  management: ["الإدارة", "Management"],
  financial: ["الحسابات", "Financial department"],
} as const;
export type Word = keyof typeof W;

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: (w: Word) => string }>({
  lang: "ar",
  setLang: () => {},
  t: (w) => W[w][0],
});

export function LangProvider({ children, doc = false }: { children: ReactNode; doc?: boolean }) {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem("lt.corp.lang") === "en" ? "en" : "ar";
    } catch {
      return "ar";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("lt.corp.lang", lang);
    } catch {
      /* private mode */
    }
    if (doc) {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    }
  }, [lang, doc]);
  return (
    <Ctx.Provider value={{ lang, setLang, t: (w) => W[w][lang === "ar" ? 0 : 1] }}>
      {children}
    </Ctx.Provider>
  );
}
export const useLang = () => useContext(Ctx);
