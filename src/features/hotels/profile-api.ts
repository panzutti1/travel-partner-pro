// «صفحة الفندق للعرض»: reads and writes through public.hotel_profile* / hotel_photo* (ops_private rules).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/features/master-data/model";
import { readProfile, type HotelProfile } from "./profile";

type DbErr = { code?: string; message?: string } | null;
function fail(error: DbErr, fallback: string): never {
  const msg = error?.message ?? "";
  throw new Error(/[؀-ۿ]/.test(msg) ? msg : dbErrorMessage(error, fallback));
}

export const profileKeys = {
  one: (id: string) => ["hotel-profile", id] as const,
};

export function profileQuery(id: string) {
  return queryOptions({
    queryKey: profileKeys.one(id),
    queryFn: async (): Promise<HotelProfile> => {
      const r = await supabase.rpc("hotel_profile", { _hotel: id });
      if (r.error) fail(r.error, "تعذر تحميل صفحة الفندق.");
      return readProfile(r.data);
    },
    staleTime: 60_000,
  });
}

export type ProfileInput = Partial<{
  description: string;
  highlights: string;
  amenities: string[];
  latitude: number | null;
  longitude: number | null;
  map_url: string;
  check_in_time: string;
  check_out_time: string;
  web_extra: Record<string, unknown>;
}>;

export async function saveProfile(id: string, p: ProfileInput): Promise<HotelProfile> {
  const r = await supabase.rpc("hotel_profile_save", { _hotel: id, _p: p as unknown as Json });
  if (r.error) fail(r.error, "تعذر حفظ تفاصيل الفندق.");
  return readProfile(r.data);
}

export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";
export const PHOTO_MAX_MB = 8;

export function photoProblem(f: File): string | null {
  if (!PHOTO_ACCEPT.split(",").includes(f.type))
    return `«${f.name}»: الصورة لازم JPG أو PNG أو WEBP`;
  if (f.size > PHOTO_MAX_MB * 1024 * 1024) return `«${f.name}»: أكبر من ${PHOTO_MAX_MB} ميجا`;
  return null;
}

/** Uploads one photo to hotel-photos and adds it to the gallery. */
export async function addPhoto(hotelId: string, file: File, roomTypeId: string | null) {
  const bad = photoProblem(file);
  if (bad) throw new Error(bad);
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${hotelId}/photo-${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("hotel-photos")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(`تعذر رفع «${file.name}»: ${up.error.message}`);
  const caption = file.name
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .slice(0, 200);
  const r = await supabase.rpc("hotel_photo_add", {
    _hotel: hotelId,
    _path: path,
    _caption: /^(img|dsc|photo|image|whatsapp)/i.test(caption) ? "" : caption,
    _room: roomTypeId as string,
  });
  if (r.error) fail(r.error, "تعذر إضافة الصورة.");
}

export async function setPhoto(
  id: string,
  p: Partial<{ caption: string; room_type_id: string | null; active: boolean; cover: boolean }>,
) {
  const r = await supabase.rpc("hotel_photo_set", { _id: id, _p: p as unknown as Json });
  if (r.error) fail(r.error, "تعذر حفظ الصورة.");
}

export async function orderPhotos(hotelId: string, ids: string[]) {
  const r = await supabase.rpc("hotel_photos_order", { _hotel: hotelId, _ids: ids });
  if (r.error) fail(r.error, "تعذر ترتيب الصور.");
}
