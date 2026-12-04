import type { VenueVideoAd } from "@workspace/api-client-react";
import type { CarouselVenueAd } from "../components/home/PremiumHeroCarousel";

/** The home header is reserved for active venue video advertisements. */
export function buildHomeCarousel(
  ads: readonly VenueVideoAd[],
  apiBase: string,
): CarouselVenueAd[] {
  return ads.filter((ad) => ad.isActive).map((ad) => ({
    id: `venue-ad-${ad.id}`,
    type: "venue-ad" as const,
    venueId: ad.venueId,
    venueName: ad.venueName,
    venueCity: ad.venueCity,
    videoUrl: `${apiBase}/storage${ad.videoObjectPath}`,
  }));
}
