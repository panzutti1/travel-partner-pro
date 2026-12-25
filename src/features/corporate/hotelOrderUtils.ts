export function orderHotels<T extends { destination: string; destination_rank?: number | null }>(
  hotels: T[],
  destination: string,
) {
  if (!destination) return hotels;
  return hotels
    .filter((hotel) => hotel.destination === destination)
    .sort((a, b) => (a.destination_rank ?? Infinity) - (b.destination_rank ?? Infinity));
}

export function moveHotel<T>(rows: T[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return rows;
  const next = rows.slice();
  next.splice(to, 0, next.splice(from, 1)[0]!);
  return next;
}
