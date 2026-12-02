export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface LocatedEvent {
  id: string;
  venueId?: string | number | null;
}

export interface LocatedVenue {
  id: string | number;
  latitude?: number | null;
  longitude?: number | null;
}

export function validCoordinates(
  value: { latitude?: number | null; longitude?: number | null },
): value is Coordinates {
  return typeof value.latitude === "number" && Number.isFinite(value.latitude)
    && Math.abs(value.latitude) <= 90
    && typeof value.longitude === "number" && Number.isFinite(value.longitude)
    && Math.abs(value.longitude) <= 180;
}

/** Great-circle distance, not a driving-route estimate. Zero coordinates are valid. */
export function distanceKm(from: Coordinates, to: Coordinates): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const a = Math.sin(radians(to.latitude - from.latitude) / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude))
    * Math.sin(radians(to.longitude - from.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

export function nearbyEvents<T extends LocatedEvent>(
  events: readonly T[],
  venues: readonly LocatedVenue[],
  position: Coordinates,
  radiusKm: number,
): (T & { distanceKm: number })[] {
  if (!validCoordinates(position) || !Number.isFinite(radiusKm) || radiusKm <= 0) return [];
  const venueMap = new Map(venues.map((venue) => [String(venue.id), venue]));
  return events.flatMap((event) => {
    const venue = event.venueId == null ? undefined : venueMap.get(String(event.venueId).replace(/^api_/, ""));
    // The linked venue is the source of truth, even when the event has a
    // different or outdated position. Never substitute a city or event point.
    if (!venue || !validCoordinates(venue)) return [];
    const distance = distanceKm(position, venue);
    return distance <= radiusKm ? [{ ...event, distanceKm: distance }] : [];
  }).sort((left, right) => left.distanceKm - right.distanceKm);
}

/** Nearby venues do not need an associated event to appear. */
export function nearbyVenues<T extends LocatedVenue>(
  venues: readonly T[],
  position: Coordinates,
  radiusKm: number,
): (T & { distanceKm: number })[] {
  if (!validCoordinates(position) || !Number.isFinite(radiusKm) || radiusKm <= 0) return [];
  return venues.flatMap((venue) => {
    if (!validCoordinates(venue)) return [];
    const distance = distanceKm(position, venue);
    return distance <= radiusKm ? [{ ...venue, distanceKm: distance }] : [];
  }).sort((left, right) => left.distanceKm - right.distanceKm);
}
