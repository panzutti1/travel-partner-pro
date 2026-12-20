// Arabic (RTL, default) / English (LTR). The choice is kept on the device (lt.corp.lang).
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "ar" | "en";
const W = {
  portal: ["بوابة الشركات", "B2B Partner Portal"],
  home: ["الرئيسية", "Home"],
  rates: ["أسعار الفنادق", "Hotel rates"],
  newRequest: ["طلب حجز جديد", "New booking request"],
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
  arrival: ["تاريخ الوصول", "Arrival"],
  departure: ["تاريخ المغادرة", "Departure"],
  rooms: ["عدد الغرف", "Rooms"],
  room: ["غرفة", "room"],
  guests: ["الضيوف", "Guests"],
  adult: ["بالغ", "adults"],
  search: ["بحث", "Search"],
  found: ["تم العثور على", "Found"],
  hotelsIn: ["فنادق في", "hotels in"],
  hotelsWord: ["فنادق", "hotels"],
  sort: ["ترتيب حسب", "Sort by"],
  sortPop: ["الأكثر طلبًا", "Most requested"],
  sortLow: ["الأقل سعرًا", "Lowest price"],
  sortHigh: ["الأعلى سعرًا", "Highest price"],
  sortStars: ["النجوم", "Stars"],
  book: ["طلب حجز", "Request booking"],
  details: ["تفاصيل الفندق", "Hotel details"],
  noRates: [
    "مفيش أسعار للتواريخ دي — اسألنا على واتساب",
    "No rates for these dates — ask us on WhatsApp",
  ],
  noHotels: ["مفيش فنادق منشورة دلوقتي.", "No hotels published right now."],
  hidden: [
    "فنادق مالهاش أسعار في التواريخ المختارة",
    "hotels have no rates for the selected dates",
  ],
  contractRates: ["الأسعار التعاقدية", "Contract rates"],
  hotelInfo: ["معلومات الفندق", "Hotel information"],
  childPolicy: ["سياسات الأطفال", "Child policy"],
  gallery: ["معرض الصور", "Gallery"],
  period: ["الفترة", "Period"],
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
  bookWa: ["طلب حجز عبر WhatsApp", "Request booking via WhatsApp"],
  formTitle: ["طلب حجز — بيانات سريعة", "Booking request — quick details"],
  agency: ["اسم الشركة", "Travel agency"],
  contact: ["اسم المسؤول", "Contact person"],
  mobile: ["رقم الموبايل", "Mobile number"],
  adults: ["عدد البالغين", "Adults"],
  children: ["عدد الأطفال", "Children"],
  roomType: ["نوع الغرفة", "Room type"],
  price: ["السعر التعاقدي المعروض", "Displayed contract price"],
  optional: ["(اختياري)", "(optional)"],
  send: ["إرسال الطلب عبر WhatsApp", "Send request via WhatsApp"],
  opened: [
    "اتفتح واتساب برسالة جاهزة — اضغط «إرسال» هناك عشان الطلب يوصلنا.",
    "WhatsApp opened with your message ready — press Send there so we receive it.",
  ],
  openAgain: ["افتح واتساب تاني", "Open WhatsApp again"],
  noWa: ["رقم الواتساب مش متاح دلوقتي — كلّمنا على", "WhatsApp isn't available now — call us on"],
  close: ["إغلاق", "Close"],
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
  nights: ["ليالي", "nights"],
  welcome: ["مرحبًا بشركاء لوكيشن ترافيل", "Welcome, Location Travel partners"],
  stay: ["مدة الإقامة", "Stay"],
  uncovered: ["ليالي مالهاش سعر — السعر عند الطلب", "nights have no rate — price on request"],
  roomLabel: ["الغرفة", "Room"],
  sendTo: ["طلبك هيوصل على واتساب لـ", "Your request goes on WhatsApp to"],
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
