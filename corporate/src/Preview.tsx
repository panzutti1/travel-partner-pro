// The system's «معاينة على موقع B2B» (src/features/corporate/PreviewDialog.tsx): the site's own hotel page, drawn from
// the saved data, inside the dialog. Booking is off in the preview.
import type { SiteHotel } from "../../src/features/corporate/model";
import { HotelPage } from "./HotelPage";
import { LangProvider } from "./i18n";
import { CSS } from "./styles";

export default function Preview({
  hotel,
  today,
  photo,
}: {
  hotel: SiteHotel;
  today: string;
  photo: (p: string) => string;
}) {
  return (
    <div className="ltc" dir="rtl" style={{ padding: 20 }}>
      <style>{CSS}</style>
      <LangProvider>
        <HotelPage h={hotel} today={today} photo={photo} />
      </LangProvider>
    </div>
  );
}
