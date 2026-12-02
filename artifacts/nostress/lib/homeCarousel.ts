import type { VenueVideoAd } from "@workspace/api-client-react";
import type { CarouselEvent, CarouselItem } from "../components/home/PremiumHeroCarousel";

/** All active video ads precede the existing event-image slides. */
export function buildHomeCarousel(
  events: readonly CarouselEvent[],
  ads: readonly VenueVideoAd[],
  apiBase: string,
): CarouselItem[] {
  const videoSlides: CarouselItem[] = ads.filter((ad) => ad.isActive).map((ad) => ({
    id: `venue-ad-${ad.id}`,
    type: "venue-ad" as const,
    venueId: ad.venueId,
    venueName: ad.venueName,
    venueCity: ad.venueCity,
    videoUrl: `${apiBase}/storage${ad.videoObjectPath}`,
  }));
  return [...videoSlides, ...events.slice(0, 6)];
}
