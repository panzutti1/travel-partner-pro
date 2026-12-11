// English for the interface, keyed by the Arabic text it replaces. Missing keys fall back to Arabic.
// Keep keys byte-identical to the Arabic used in the code (PageHeader titles, nav labels, dashboard labels).
export const EN: Record<string, string> = {
  "مستحقات الدفع": "Supplier payables",
  "إعدادات الشركة": "Company settings",
  "تصغير القائمة": "Collapse menu",
  "اسم الشركة واللوجو واللون والتليفونات والحسابات البنكية. كل ده بيظهر في القائمة الجانبية وعلى الفاوتشر وعرض السعر وبيان الحساب والإيصال.":
    "Company name, logo, colour, phones and bank accounts. They appear in the sidebar and on every voucher, quote, invoice and receipt.",
  "المستحق للفنادق والموردين على كل حجز اتبعت لهم ولسه ما اتدفعش بالكامل. ميعاد الدفع = يوم الوصول ناقص مدة الدفع للمورد (من ملف الفندق أو المورد)، والحسابات تقدر تحدد ميعاد مخصوص لأي حجز.":
    "What we owe each hotel and supplier on every booking already sent to them and not fully paid. Due date = arrival day minus the supplier's payment days (set on the hotel or supplier), and finance can set a specific date for any booking.",
  "تحصيل الحجوزات": "Collections",
  "كل حجز اتبعت للفندق أو المورد ولسه فيه فلوس على العميل — الفنادق والخدمات مع بعض. «متأخر» يعني العميل وصل أو الخدمة بدأت ولسه ما دفعش. افتح الحجز لتسجيل الدفعة أو رد الزيادة.":
    "Every booking sent to the hotel or supplier where the customer still owes money — hotels and services together. «Late» means the guest has arrived or the service has started and it is still unpaid. Open the booking to record a payment or return an overpayment.",
  "لوحة الحسابات": "Finance desk",
  "كل اللي مستني الحسابات النهارده في مكان واحد: تحصيل، تحويلات تتأكد، مدفوعات للموردين، وأرصدة الخزائن. اضغط على أي كارت يفتح الشاشة بتاعته.":
    "Everything waiting for finance today in one place: collections, transfers to verify, supplier payments and cash balances. Click any card to open its screen.",
  "أرصدة العملاء والائتمان": "Customer balances & credit",
  "عميل كاش يدفع قبل الإرسال. عميل كريديت يشحن رصيدًا بتحويل (يُحتسب بعد تأكيد الحسابات)، والحجز يُخصم من رصيده ثم من حده الائتماني تلقائيًا؛ ما فوق الحد ينتظر موافقة الحسابات. العميل المورد: مستحقاته عندنا تتحول لرصيد بالمقاصة.":
    "Cash customers pay before the booking is sent. Credit customers top up by transfer (counted once finance confirms it); bookings are deducted from their balance, then from their credit limit, automatically — anything above the limit waits for finance approval. Customers who are also suppliers: what we owe them becomes balance through netting.",
  "حجوزات أخرى": "Other bookings",
  "طيران، حج، عمرة، تأشيرات ونقل: ابحث عن الشركة، اتصل بها للسعر، واحجز للعميل بالتكلفة وسعر البيع، ثم تابع: انتظار التأكيد ← تأكيد من المورد ← حجز مؤكد ← تنفيذ الخدمة.":
    "Flights, hajj, umrah, visas and transport: find the company, call for the price, book for the customer with cost and sell price, then follow: awaiting confirmation → supplier confirmation → confirmed → service delivered.",
  "موردو الخدمات": "Service suppliers",
  "سجّل كل شركة وخدماتها: طيران، حج، عمرة، تأشيرات (بالدول)، نقل (من/إلى). السعر لا يُسجل هنا — فريق الحجوزات يتصل بالشركة ويسجل التكلفة في كل حجز.":
    "Register each company and what it offers: flights, hajj, umrah, visas (by country), transport (from/to). No prices here — the booking team calls the company and records the cost on each booking.",
  "تأكيد التحويلات": "Transfer verification",
  "كل تحويل بنكي يسجله فريق الحجوزات يظهر هنا. راجع كشف الحساب: لو المبلغ وصل اضغط «وصل التحويل»، ولو لم يصل اضغط «لم يصل» فيُلغى المبلغ من الحساب ومن المدفوع على الحجز ويظهر تنبيه لفريق الحجوزات.":
    "Every bank transfer recorded by the booking team shows up here. Check the bank statement: if the money arrived press «Received»; if not, press «Not received» — the amount is removed from the account and from the booking, and the booking team is alerted.",
  الفنادق: "Hotels",
  "اضغط على أي فندق لتفتح صفحته: البيانات وأنواع الغرف والأسعار (وسط الأسبوع، الويك إند، الأيام الخاصة) والغرف المتاحة، كلها في مكان واحد.":
    "Open any hotel to see its data, room types, prices (weekdays, weekends, special dates) and availability in one place.",
  "سندات القبض والصرف": "Receipts & payments",
  "كل حركة فلوس سند مُرحّل لا يُعدل؛ التصحيح بقيد عكسي. التحصيل ليس إيرادًا، والمبلغ غير المخصص يبقى رصيدًا مقدمًا.":
    "Every money movement is a posted voucher that cannot be edited; corrections use a reversal. Collections are not revenue, and unallocated amounts stay as advance balance.",
  "طلبات التسعير": "Pricing requests",
  "للفنادق والخدمات غير المتعاقد عليها: المبيعات ترسل الطلب، وفريق التعاقدات يرد بالتكلفة وسعر البيع المقترح، ويُحفظ السعر لاستخدامه في الحجز.":
    "For hotels and services without a contract: sales sends the request, contracting replies with cost and suggested sell price, and the price is saved for booking.",
  "الخزن والحسابات": "Cash boxes & accounts",
  "كل خزينة أو حساب بنكي أو محفظة له كود وعملة. الأرصدة الافتتاحية والحركات تُسجل في المرحلة المالية، ولا يُعدل الرصيد يدويًا.":
    "Every cash box, bank account or wallet has a code and a currency. Opening balances and movements are posted through finance; balances are never edited by hand.",
  "حجز فنادق": "Hotel bookings",
  "اختر الفندق، حدد التاريخ والغرف واحجز للعميل، ثم تابع الحجز: انتظار التأكيد ← تأكيد من الفندق ← حجز مؤكد ← تسكين.":
    "Pick the hotel, dates and rooms and book for the customer, then follow the booking: awaiting confirmation → hotel confirmation → confirmed → check-in.",
  "العملاء والموردون": "Customers & suppliers",
  "ملف واحد لكل جهة؛ يمكن أن تكون الجهة عميلًا أو موردًا أو الاثنين، مع فصل الحسابين في المراحل المالية.":
    "One file per party; a party can be a customer, a supplier or both, with the two accounts kept apart in finance.",
  "أرصدة الخزائن والحسابات": "Cash & bank balances",
  "الرصيد محسوب من الحركات الفعلية فقط. الدفع المباشر للفندق لا يظهر هنا لأنه لم يدخل حسابات الشركة.":
    "Balances are computed from actual movements only. Direct payments to hotels do not appear here because they never entered company accounts.",
  الحجوزات: "Reservations",
  "كل حجز ملف واحد يضم إقامات بعدة فنادق ونقل وخدمات. حالة الحجز تشغيلية فقط؛ حالة السداد تُضاف في المرحلة المالية.":
    "Each reservation is one file with stays in several hotels, transport and services. Reservation status is operational only; payment status comes from finance.",
  "أسعار النقل": "Transport rates",
  "سعر الكرسي (بيع وتكلفة) لكل مسار وفترة. أسعار الفنادق تُدار من صفحة كل فندق.":
    "Seat price (sell and cost) per route and period. Hotel prices are managed from each hotel's page.",
  "البحث عن فندق": "Hotel search",
  "اختر التاريخ والمحافظة أو المدينة لترى الفنادق وسعر الإقامة لكل نوع غرفة والغرف المتاحة، ثم احجز مباشرة.":
    "Pick the dates and a governorate or city to see hotels, the stay price per room type and availability, then book directly.",
  "مؤشرات الأداء": "Performance KPIs",
  "البيانات المرجعية": "Reference data",
  "القوائم التي تختار منها الشاشات الأخرى. تُضاف وتُعدل من هنا دون تعديل برمجي، ولا تُحذف؛ يمكن إيقافها فقط.":
    "The lists other screens pick from. Add and edit them here without code changes; they are never deleted, only deactivated.",
  "تسعير البيع": "Sell pricing",
  "كل فترة تكلفة يدخلها التعاقدات في صفحة الفندق تظهر هنا. حدد سعر البيع والحد الأدنى للبيع لكل نوع غرفة؛ الحجوزات تبيع بأي سعر بين الحد الأدنى وسعر البيع، والأقل من الحد الأدنى يحتاج موافقة المدير.":
    "Every cost period contracting enters on a hotel page appears here. Set the sell price and minimum sell price per room type; bookings may sell anywhere between the minimum and the sell price, below the minimum needs manager approval.",
  "طلبات التحويل": "Transfer requests",
  "أي موظف يطلب تحويل أو صرف (سحب من رصيد عميل، جدية حجز لفندق/مورد، أو سبب آخر). المدير العام وحده يوافق، وبعد الموافقة يظهر الطلب للحسابات في «طلب تحويل عاجل» لتنفيذه.":
    "Any employee can request a transfer or payment (customer withdrawal, booking deposit to a hotel/supplier, or another reason). Only the general manager approves; approved requests go to finance under «Urgent transfers» to be paid.",
  "أرصدة العملاء والموردين": "Customer & supplier balances",
  "كل الأرقام محسوبة من الحجوزات والسندات مباشرة، وكل عملة لوحدها بدون تحويل.":
    "All figures are computed directly from bookings and vouchers, each currency on its own without conversion.",
  الرئيسية: "Home",
  الطلبات: "Requests",
  التعاقدات: "Contracting",
  "الحسابات والمالية": "Finance",
  "الإعدادات والإدارة": "Settings & admin",
  "المبيعات والحجوزات": "Sales & bookings",
  المبيعات: "Sales",
  الموظفين: "People",
  الحسابات: "Finance",
  الإعدادات: "Settings",
  "أقسام الشركة": "Departments",
  حسابي: "My account",
  مؤشراتي: "My KPIs",
  "غيّر صورتي": "Change photo",
  "حط صورتك": "Add your photo",
  شيلها: "Remove",
  "الصورة اتغيرت": "Photo updated",
  "الصورة اتشالت": "Photo removed",
  "تعذر رفع الصورة": "Upload failed",
  "تعذر شيل الصورة": "Could not remove the photo",
  "مراحل الحجز": "Booking stages",
  "الوصول والإقامة": "Arrivals & stays",
  "الوصول": "Arrivals",
  "أرصدة العملاء": "Customer balances",
  "طلب تحويل عاجل": "Urgent transfers",
  "تحصيل ومردودات الفنادق": "Hotel collections & refunds",
  "تحصيل الحجوزات الأخرى": "Other bookings collections",
  "أرصدة الخزائن": "Cash balances",
  "الخزن والحسابات البنكية": "Cash boxes & bank accounts",
  "المستخدمون والأدوار": "Users & roles",
  "سجل التدقيق": "Audit log",
  "مركز المتابعة والنشاط": "Activity & audit center",
  "تسجيل الخروج": "Sign out",
  "القائمة الرئيسية": "Main menu",
  "مسار الصفحة": "Breadcrumb",
  "فتح القائمة": "Open menu",
  "مسؤول النظام": "System administrator",
  "المدير العام": "General manager",
  "الحجوزات والعمليات": "Bookings & operations",
  "المبيعات وخدمة العملاء": "Sales & customer service",
  "المحاسبة والمالية": "Accounting & finance",
  "المشتريات وعلاقات الموردين": "Purchasing & supplier relations",
  "عرض فقط": "View only",
  "مكتب المدير العام": "General manager's desk",
  المدير: "GM",
  "محتاج موافقتك": "Needs your approval",
  "مستني موافقتك": "waiting for your approval",
  "كل حاجة مستنية موافقتك في مكان واحد: وافق أو ارفض من هنا على طول.":
    "Everything waiting for your approval in one place: approve or refuse right here.",
  "موردين وعملاء": "Suppliers & customers",
  "الموردين والخدمات": "Suppliers & services",
  "كل الموردين": "All suppliers",
  "خدمات الموردين": "Supplier services",
  "كل العملاء والجهات": "All customers & parties",
  العملاء: "Customers",
  "العروض والباقات": "Offers & packages",
  "كشوف الحساب": "Statements",
  "إضافة خدمة": "Add a service",
  "إضافة مورد": "Add a supplier",
  "كل العملاء": "All customers",
  "سجل العملاء والجهات": "Customer & party records",
  "مستني موافقة المدير": "Waiting for GM approval",
};
