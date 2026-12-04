import React, {
  useState, useMemo, useEffect, useCallback, useRef,
} from "react";
import {
  Animated,
  Dimensions,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Platform,
  RefreshControl,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { safePush } from "@/lib/navigation";

import { useT, useApp, useColors } from "@/context/AppContext";
import { useLowDataMode } from "@/context/NetworkContext";
import { ColorPalette } from "@/constants/colors";
import { parseDateLocal } from "@/lib/formatDate";
import {
  Fonts, FontSize, LetterSpacing,
} from "@/constants/typography";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CategoryPill } from "@/components/CategoryPill";
import { LocationPickerModal } from "@/components/LocationPickerModal";
import { EventCard } from "@/components/EventCard";
import { VenueCard } from "@/components/VenueCard";
import { PremiumHeroCarousel, type CarouselItem } from "@/components/home/PremiumHeroCarousel";
import { AIAssistantLogo } from "@/components/AIAssistantLogo";
import { API_BASE } from "@/lib/apiBase";
import { useGetVenueVideoAds } from "@workspace/api-client-react";
import { NearbyVenues } from "@/components/home/NearbyEvents";
import { buildHomeCarousel } from "@/lib/homeCarousel";
import { selectHomeUpcoming } from "@/lib/homeUpcoming";

// ─── Types ────────────────────────────────────────────────────────────────────
type ApiEvent = {
  id: string | number;
  title: string;
  titleFr?: string;
  description?: string | null;
  descriptionFr?: string | null;
  category?: string | null;
  city?: string | null;
  venue?: string | null;
  date: string;
  time?: string | null;
  imageUrl?: string | null;
  price?: number | null;
  status?: string;
  venueId?: string | number | null;
  latitude?: number | null;
  longitude?: number | null;
};

type DateRange = "all" | "today" | "week" | "month";
type PriceMode = "all" | "free" | "paid";
type SortKey  = "dateAsc" | "dateDesc" | "priceAsc" | "priceDesc";

const DEFAULT_FILTERS = {
  dateRange: "all" as DateRange,
  priceMode: "all" as PriceMode,
  maxPrice: 50000,
  sort: "dateAsc" as SortKey,
};

const { width: SCREEN_W } = Dimensions.get("window");

// ─── Greeting ─────────────────────────────────────────────────────────────────
function getGreeting(lang: string): string {
  const h = new Date().getHours();
  if (lang === "fr") {
    if (h < 5)  return "Bonne nuit 🌙";
    if (h < 12) return "Bonjour ☀️";
    if (h < 18) return "Bon après-midi 🌤";
    return "Bonsoir ✨";
  }
  if (h < 5)  return "Good night 🌙";
  if (h < 12) return "Good morning ☀️";
  if (h < 18) return "Good afternoon 🌤";
  return "Good evening ✨";
}

// ─── Skeleton placeholder ─────────────────────────────────────────────────────
function SkeletonCard({ C, width = 200, height = 180 }: { C: ColorPalette; width?: number; height?: number }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 900, useNativeDriver: false }),
        Animated.timing(anim, { toValue: 0, duration: 900, useNativeDriver: false }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);
  const bg = anim.interpolate({ inputRange: [0, 1], outputRange: [C.card, C.card2] });
  return (
    <Animated.View style={{ width, height, borderRadius: 18, backgroundColor: bg }} />
  );
}

// ─── Section header ───────────────────────────────────────────────────────────
function SectionHeader({
  title, seeAllLabel, onSeeAll, icon, C,
}: {
  title: string;
  seeAllLabel?: string;
  onSeeAll?: () => void;
  icon?: React.ReactNode;
  C: ColorPalette;
}) {
  return (
    <View style={sh.row}>
      <View style={sh.titleRow}>
        {icon}
        <Text style={[sh.title, { color: C.text }]}>{title}</Text>
      </View>
      {onSeeAll && seeAllLabel ? (
        <TouchableOpacity onPress={onSeeAll} hitSlop={10}>
          <Text style={[sh.seeAll, { color: C.lavender }]}>{seeAllLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
const sh = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14, paddingHorizontal: 20 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontFamily: Fonts.bold, fontSize: FontSize.lg, letterSpacing: LetterSpacing.tight },
  seeAll: { fontFamily: Fonts.semiBold, fontSize: FontSize.sm, letterSpacing: LetterSpacing.wide },
});


// ─── Filter chip ──────────────────────────────────────────────────────────────
function Chip({ label, active, onPress, C }: { label: string; active: boolean; onPress: () => void; C: ColorPalette }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={[fc.chip, { backgroundColor: active ? C.lavender : C.card, borderColor: active ? C.lavender : C.border }]}
    >
      <Text style={[fc.text, { color: active ? "#fff" : C.text, fontFamily: active ? Fonts.semiBold : Fonts.regular }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}
const fc = StyleSheet.create({
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderWidth: 1 },
  text: { fontSize: FontSize.sm, letterSpacing: LetterSpacing.normal },
});

// ─── Main screen ──────────────────────────────────────────────────────────────
export default function HomeScreen() {
  const t = useT();
  const C = useColors();
  const { lang, selectedCity, setSelectedCity, selectedCategory, setSelectedCategory, configEventCategories, configCities, unreadCount, isFavoriteVenue, toggleFavoriteVenue, refreshConfig } = useApp();
  const insets = useSafeAreaInsets();
  const lowData = useLowDataMode();
  const venueVideoAdsQuery = useGetVenueVideoAds();
  const [heroVisible, setHeroVisible] = useState(true);
  const [refreshing, setRefreshing]       = useState(false);
  // Chargement progressif — chaque section a son propre état
  const [heroLoading, setHeroLoading]         = useState(true);
  const [popularLoading, setPopularLoading]   = useState(true);
  const [venueLoading, setVenueLoading]       = useState(true);
  const [allLoading, setAllLoading]           = useState(true);
  const [locationVenuesLoading, setLocationVenuesLoading] = useState(true);
  const [nearbyVenuesError, setNearbyVenuesError] = useState(false);
  const [apiEvents, setApiEvents]             = useState<ApiEvent[]>([]);
  const [apiVenues, setApiVenues]             = useState<any[]>([]);
  const [popularEvents, setPopularEvents]     = useState<any[]>([]);
  const [popularVenues, setPopularVenues]     = useState<any[]>([]);
  const [filterOpen, setFilterOpen]           = useState(false);
  const [filters, setFilters]                 = useState(DEFAULT_FILTERS);
  const [draftFilters, setDraftFilters]       = useState(DEFAULT_FILTERS);
  const [draftCategory, setDraftCategory] = useState("");
  const [locationRefreshKey, setLocationRefreshKey] = useState(0);
  // Localisation
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [usingGPS, setUsingGPS]               = useState(false);

  // Commodité : vrai quand toutes les sections ont fini
  const loading = heroLoading && popularLoading && allLoading;

  // Fade-in animation for sections
  const fadeAnim = useRef(new Animated.Value(0)).current;

  const greeting = useMemo(() => getGreeting(lang), [lang]);

  // Nom affiché de la ville sélectionnée (slug → name)
  const selectedCityName = useMemo(() => {
    if (!selectedCity) return null;
    const found = configCities.find((c) => c.slug === selectedCity);
    return found?.name ?? selectedCity;
  }, [selectedCity, configCities]);

  const locationLabel = usingGPS
    ? (lang === "fr" ? "Ma position" : "My location")
    : selectedCityName ?? (lang === "fr" ? "Choisir une localisation" : "Choose a location");

  // Persistance GPS mode
  useEffect(() => {
    AsyncStorage.getItem("ns_using_gps")
      .then((v) => { if (v === "true") setUsingGPS(true); })
      .catch(() => {});
  }, []);

  // Chargement progressif — chaque endpoint révèle sa section dès qu'il répond
  const loadEvents = useCallback(async () => {
    setAllLoading(true);
    setLocationVenuesLoading(true);
    setNearbyVenuesError(false);
    const allP = fetch(`${API_BASE}/events`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(d => { setApiEvents(Array.isArray(d?.events) ? d.events : []); })
      .catch(() => { setApiEvents([]); })
      .finally(() => setAllLoading(false));

    const venuesP = fetch(`${API_BASE}/venues`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(d => { setApiVenues(Array.isArray(d?.venues) ? d.venues : []); })
      .catch(() => { setApiVenues([]); setNearbyVenuesError(true); })
      .finally(() => setLocationVenuesLoading(false));

    const popularEventsP = fetch(`${API_BASE}/events/popular`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { setPopularEvents(Array.isArray(d?.events) ? d.events : []); })
      .catch(() => setPopularEvents([]))
      .finally(() => setHeroLoading(false));

    const popularVenuesP = fetch(`${API_BASE}/venues/popular`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { setPopularVenues(Array.isArray(d?.venues) ? d.venues : []); })
      .catch(() => setPopularVenues([]))
      .finally(() => { setVenueLoading(false); setPopularLoading(false); });

    await Promise.allSettled([allP, venuesP, popularEventsP, popularVenuesP]);
  }, []);

  const initialLoad = useCallback(async () => {
    setHeroLoading(true); setPopularLoading(true);
    setVenueLoading(true); setAllLoading(true);
    await loadEvents();
    Animated.timing(fadeAnim, { toValue: 1, duration: 350, useNativeDriver: true }).start();
  }, [loadEvents]);

  useFocusEffect(useCallback(() => {
    setApiEvents([]); setApiVenues([]); setPopularEvents([]); setPopularVenues([]);
    fadeAnim.setValue(0);
    initialLoad();
    void refreshConfig();
  }, [initialLoad, refreshConfig]));

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setLocationRefreshKey((key) => key + 1);
    Promise.allSettled([loadEvents(), venueVideoAdsQuery.refetch(), refreshConfig()]).finally(() => setRefreshing(false));
  }, [loadEvents, venueVideoAdsQuery.refetch, refreshConfig]);

  // Derived data
  const allEvents = useMemo(() => apiEvents.map((e) => ({
    id: String(e.id),
    title: e.title || e.titleFr || "",
    titleFr: e.titleFr || e.title || "",
    category: e.category || "",
    city: e.city || "",
    venue: e.venue || "",
    venueId: e.venueId == null ? undefined : String(e.venueId),
    latitude: e.latitude,
    longitude: e.longitude,
    date: e.date,
    time: e.time || "",
    description: e.description || e.descriptionFr || "",
    descriptionFr: e.descriptionFr || e.description || "",
    priceFCFA: typeof e.price === "number" ? e.price : 0,
    isFree: !e.price || e.price === 0,
    imageUrl: e.imageUrl || undefined,
    status: "approved" as const,
  })), [apiEvents]);

  const filteredEvents = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endToday = new Date(today.getTime() + 86400000);
    const endWeek  = new Date(today.getTime() + 7 * 86400000);
    const endMonth = new Date(today.getTime() + 31 * 86400000);

    return allEvents
      .filter((e) => {
        const ed = parseDateLocal(e.date);
        if (ed && ed < today) return false;
        if ((e as any).status === "cancelled") return false;
        const matchCity = !selectedCity || e.city.toLowerCase() === (selectedCityName ?? selectedCity).toLowerCase();
        const matchCat  = !selectedCategory || e.category === selectedCategory;
        let matchDate = true;
        if (filters.dateRange !== "all") {
          const d = parseDateLocal(e.date);
          if (!d) { matchDate = false; }
          else if (filters.dateRange === "today")  matchDate = d >= today && d < endToday;
          else if (filters.dateRange === "week")   matchDate = d >= today && d < endWeek;
          else if (filters.dateRange === "month")  matchDate = d >= today && d < endMonth;
        }
        const free = e.isFree || (e.priceFCFA ?? 0) === 0;
        let matchPrice = true;
        if (filters.priceMode === "free") matchPrice = free;
        else if (filters.priceMode === "paid") matchPrice = !free;
        return matchCity && matchCat && matchDate && matchPrice;
      })
      .sort((a, b) => {
        const da = new Date(a.date).getTime() || 0;
        const db = new Date(b.date).getTime() || 0;
        if (filters.sort === "dateDesc") return db - da;
        if (filters.sort === "priceAsc")  return (a.priceFCFA ?? 0) - (b.priceFCFA ?? 0);
        if (filters.sort === "priceDesc") return (b.priceFCFA ?? 0) - (a.priceFCFA ?? 0);
        return da - db;
      });
  }, [allEvents, selectedCity, selectedCityName, selectedCategory, filters]);

  const boomEvents = useMemo(() => {
    const matchingIds = new Set(filteredEvents.map((event) => event.id));
    return popularEvents.filter((event) => matchingIds.has(String(event.id)));
  }, [filteredEvents, popularEvents]);

  const carouselEvents = useMemo<CarouselItem[]>(() => {
    return buildHomeCarousel(venueVideoAdsQuery.data?.ads ?? [], API_BASE);
  }, [venueVideoAdsQuery.data]);

  const upcomingEvents = useMemo(() =>
    selectHomeUpcoming(filteredEvents),
    [filteredEvents]
  );

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (filters.dateRange !== "all") n++;
    if (filters.priceMode !== "all") n++;
    if (filters.sort !== "dateAsc") n++;
    if (selectedCategory) n++;
    return n;
  }, [filters, selectedCategory]);

  const topInset = Platform.OS === "web" ? 67 : insets.top;

  const openFilters  = () => {
    setDraftFilters(filters);
    setDraftCategory(selectedCategory);
    setFilterOpen(true);
    void refreshConfig();
  };
  const applyFilters = () => {
    setFilters(draftFilters);
    setSelectedCategory(configEventCategories.some((category) => category.key === draftCategory) ? draftCategory : "");
    setFilterOpen(false);
  };
  const resetFilters = () => { setDraftFilters(DEFAULT_FILTERS); setDraftCategory(""); };
  const openAllEvents = () => {
    const params = new URLSearchParams({
      dateRange: filters.dateRange, priceMode: filters.priceMode, sort: filters.sort,
      city: selectedCityName ?? "", category: selectedCategory ?? "",
    });
    safePush(`/all-events?${params.toString()}`);
  };

  return (
    <View style={[s.root, { backgroundColor: C.bg }]}>

      {/* ── Fixed header ─────────────────────────────────────────────────── */}
      <View style={[s.header, { paddingTop: topInset + 4, backgroundColor: C.bg, borderBottomColor: C.border }]}>

        {/* Row 1: salutation + localisation | recherche + filtres + favoris + notifs */}
        <View style={s.headerTop}>
          <View style={s.greetingCol}>
            <Text style={[s.greeting, { color: C.textMuted }]}>{greeting}</Text>
            {/* Bouton localisation premium */}
            <TouchableOpacity
              style={[
                s.locationBtn,
                {
                  backgroundColor: C.card,
                  borderColor: selectedCity || usingGPS ? C.lavender : C.border,
                },
              ]}
              onPress={() => setShowLocationPicker(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={lang === "fr" ? "Choisir une localisation" : "Choose a location"}
              hitSlop={4}
            >
              <Ionicons
                name="location"
                size={13}
                color={selectedCity || usingGPS ? C.lavender : C.gold}
              />
              <Text
                style={[
                  s.locationBtnText,
                  { color: selectedCity || usingGPS ? C.lavender : C.text },
                ]}
                numberOfLines={1}
              >
                {locationLabel}
              </Text>
              <Ionicons name="chevron-down" size={11} color={C.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={s.headerActions}>
            {/* Recherche */}
            <TouchableOpacity
              onPress={() => safePush("/search")}
              style={[s.headerActionBtn, { backgroundColor: C.card, borderColor: C.border }]}
              accessibilityLabel={lang === "fr" ? "Rechercher" : "Search"}
              accessibilityRole="button"
              hitSlop={8}
            >
              <Ionicons name="search-outline" size={18} color={C.textMuted} />
            </TouchableOpacity>
            {/* Assistant IA */}
            <TouchableOpacity
              onPress={() => safePush("/ai-assistant")}
              style={[s.aiBtn, { backgroundColor: C.gold + "18", borderColor: C.gold + "55" }]}
              accessibilityLabel={lang === "fr" ? "Assistant IA" : "AI Assistant"}
              accessibilityRole="button"
              hitSlop={8}
            >
              <AIAssistantLogo size={20} color={C.gold} noAnimation />
            </TouchableOpacity>
            {/* Favoris */}
            <TouchableOpacity
              onPress={() => safePush("/favorites")}
              style={[s.headerActionBtn, { backgroundColor: C.card, borderColor: C.border }]}
              accessibilityLabel={lang === "fr" ? "Mes favoris" : "My favorites"}
              accessibilityRole="button"
              hitSlop={8}
            >
              <Ionicons name="heart-outline" size={18} color={C.lavender} />
            </TouchableOpacity>
            {/* Notifications */}
            <TouchableOpacity
              onPress={() => safePush("/notifications")}
              style={[s.headerActionBtn, { backgroundColor: C.card, borderColor: C.border }]}
              accessibilityLabel={lang === "fr" ? "Notifications" : "Notifications"}
              accessibilityRole="button"
              hitSlop={8}
            >
              <Ionicons
                name="notifications-outline"
                size={18}
                color={unreadCount > 0 ? C.lavender : C.textMuted}
              />
              {unreadCount > 0 && (
                <View style={[s.headerBadge, { backgroundColor: C.error }]}>
                  <Text style={s.headerBadgeText}>{unreadCount > 9 ? "9+" : String(unreadCount)}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* ── Location picker modal (Phase 1C) ──────────────────────────────── */}
      <LocationPickerModal
        visible={showLocationPicker}
        onClose={() => setShowLocationPicker(false)}
        onSelectCity={(slug, _name) => {
          setSelectedCity(slug);
          setUsingGPS(false);
          AsyncStorage.setItem("ns_using_gps", "false").catch(() => {});
          setShowLocationPicker(false);
        }}
        onSelectGPS={(slug, _name) => {
          setSelectedCity(slug);
          setUsingGPS(true);
          AsyncStorage.setItem("ns_using_gps", "true").catch(() => {});
          setShowLocationPicker(false);
          setLocationRefreshKey((key) => key + 1);
        }}
        currentCity={selectedCity}
        usingGPS={usingGPS}
        lang={lang}
      />

      {/* ── Scrollable body ──────────────────────────────────────────────── */}
      <ScrollView
        style={s.scroll}
        contentContainerStyle={[s.scrollContent, { paddingBottom: Platform.OS === "web" ? 118 : 100 }]}
        showsVerticalScrollIndicator={false}
        onScroll={(event) => setHeroVisible(event.nativeEvent.contentOffset.y < 250)}
        scrollEventThrottle={100}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.lavender} />}
      >
        {/* ── Hero Carousel (ads only) ── */}
        {venueVideoAdsQuery.isLoading ? (
          <View style={s.carouselWrap}>
            <SkeletonCard C={C} width={SCREEN_W - 32} height={290} />
          </View>
        ) : carouselEvents.length > 0 ? (
          <View style={s.carouselWrap}>
            <PremiumHeroCarousel
              events={carouselEvents}
              lang={lang}
              isVisible={heroVisible}
            />
          </View>
        ) : null}

        {/* ── Filter strip ── */}
        <View style={s.filterStrip}>
          <TouchableOpacity
            onPress={openFilters}
            style={[
              s.filterStripBtn,
              {
                backgroundColor: activeFilterCount > 0 ? C.lavender : C.card,
                borderColor: activeFilterCount > 0 ? C.lavender : C.border,
              },
            ]}
            accessibilityLabel={lang === "fr" ? "Filtres" : "Filters"}
            accessibilityRole="button"
            hitSlop={6}
          >
            <Ionicons
              name="options-outline"
              size={15}
              color={activeFilterCount > 0 ? "#fff" : C.textMuted}
            />
            <Text
              style={[
                s.filterStripText,
                { color: activeFilterCount > 0 ? "#fff" : C.textMuted },
              ]}
            >
              {activeFilterCount > 0
                ? (lang === "fr" ? `Filtres (${activeFilterCount})` : `Filters (${activeFilterCount})`)
                : (lang === "fr" ? "Filtres" : "Filters")}
            </Text>
          </TouchableOpacity>
        </View>

        <Animated.View style={{ opacity: fadeAnim }}>

          <NearbyVenues
            venues={apiVenues}
            loading={locationVenuesLoading}
            venuesError={nearbyVenuesError}
            onRetry={onRefresh}
            lang={lang}
            refreshKey={locationRefreshKey}
          />

          {/* ── À ne pas manquer ── */}
          {(popularLoading || boomEvents.length > 0) && (
            <View style={s.section}>
              <SectionHeader
                title={lang === "fr" ? "Boom événement" : "Boom event"}
                seeAllLabel={lang === "fr" ? "Voir tout →" : "See all →"}
                onSeeAll={openAllEvents}
                icon={<Ionicons name="flame" size={17} color={C.gold} />}
                C={C}
              />
              {popularLoading ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.hList}>
                  {[0, 1, 2].map((i) => <SkeletonCard key={i} C={C} width={260} height={230} />)}
                </ScrollView>
              ) : (
                <FlatList
                  horizontal
                  data={boomEvents.slice(0, lowData ? 5 : 8).map((e: any) => ({
                    id: String(e.id),
                    title: e.title, titleFr: e.titleFr,
                    category: e.category, date: e.date, time: e.time,
                    venue: e.venue, city: e.city, imageUrl: e.imageUrl,
                  }))}
                  keyExtractor={(e) => "pop_" + e.id}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.hList}
                  removeClippedSubviews
                  maxToRenderPerBatch={4}
                  initialNumToRender={3}
                  windowSize={5}
                  renderItem={({ item }) => (
                    <EventCard
                      event={item}
                      variant="homePoster"
                      testID={`boom-event-${item.id}`}
                      onPress={() => safePush(`/event/${item.id}`)}
                    />
                  )}
                />
              )}
            </View>
          )}

          {/* ── Lieux tendance ── */}
          {(venueLoading || popularVenues.length > 0) && (
            <View style={s.section}>
              <SectionHeader
                title={lang === "fr" ? "Lieux tendance" : "Trending venues"}
                seeAllLabel={lang === "fr" ? "Voir tout →" : "See all →"}
                onSeeAll={() => safePush("/(tabs)/venues")}
                icon={<Ionicons name="location" size={16} color={C.gold} />}
                C={C}
              />
              {venueLoading ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.hList}>
                  {[0, 1, 2].map((i) => <SkeletonCard key={i} C={C} width={238} height={238} />)}
                </ScrollView>
              ) : (
                <FlatList
                  horizontal
                  data={popularVenues.slice(0, lowData ? 5 : 10)}
                  keyExtractor={(v) => "pv_" + String(v.id)}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.hList}
                  removeClippedSubviews
                  maxToRenderPerBatch={4}
                  initialNumToRender={3}
                  windowSize={5}
                  renderItem={({ item }) => (
                    <VenueCard
                      venue={{
                        id: String(item.id),
                        name: item.name || "",
                        type: item.type || "",
                        city: item.city || "",
                        address: item.address,
                        imageUrl: item.imageUrl,
                        blurhash: item.blurhash ?? null,
                        description: item.description,
                        isVerified: !!item.isVerified,
                      }}
                      variant="homePremium"
                      onPress={() => safePush(`/venue/api_${item.id}`)}
                      isFavorite={isFavoriteVenue(String(item.id))}
                      onToggleFavorite={() => toggleFavoriteVenue(String(item.id))}
                    />
                  )}
                />
              )}
            </View>
          )}

          {/* ── Prochainement ── */}
          {(allLoading || upcomingEvents.length > 0) && (
            <View style={s.section}>
              <SectionHeader
                title={lang === "fr" ? "Événements à venir" : "Coming soon"}
                seeAllLabel={lang === "fr" ? "Voir tout →" : "See all →"}
                onSeeAll={openAllEvents}
                icon={<Ionicons name="calendar-outline" size={16} color={C.lavender} />}
                C={C}
              />
              {allLoading ? (
                <View style={s.vList}>
                  {[0, 1, 2].map((i) => <SkeletonCard key={i} C={C} width={SCREEN_W - 40} height={128} />)}
                </View>
              ) : (
                <View style={s.vList}>
                  {upcomingEvents.map((item) => (
                    <EventCard
                      key={"up_" + item.id}
                      event={item}
                      variant="homeUpcoming"
                      testID={`upcoming-event-${item.id}`}
                      onPress={() => safePush(`/event/${item.id}`)}
                    />
                  ))}
                </View>
              )}
            </View>
          )}

          {/* La liste complète et ses filtres restent sur leur écran dédié. */}
          <TouchableOpacity
            onPress={openAllEvents}
            testID="home-all-events-link"
            accessibilityRole="button"
            style={[s.allEventsLink, { backgroundColor: C.card2, borderColor: C.border }]}
            activeOpacity={0.82}
          >
            <View style={s.allEventsLinkText}>
              <Text style={[s.allEventsLinkTitle, { color: C.text }]}>
                {lang === "fr" ? "Voir tous les événements" : "Explore all events"}
              </Text>
              <Text style={[s.allEventsLinkSubtitle, { color: C.textMuted }]}>
                {lang === "fr" ? "Trouvez votre sortie avec les filtres" : "Find your next outing with filters"}
              </Text>
            </View>
            <Ionicons name="arrow-forward" size={23} color={C.lavender} />
          </TouchableOpacity>

          {/* ── Empty state ── */}
          {!allLoading && filteredEvents.length === 0 && (
            <View style={s.empty}>
              <View style={[s.emptyIconWrap, { backgroundColor: C.card2 }]}>
                <Ionicons name="search-outline" size={32} color={C.textMuted} />
              </View>
              <Text style={[s.emptyTitle, { color: C.text }]}>
                {lang === "fr" ? "Aucun événement trouvé" : "No events found"}
              </Text>
              <Text style={[s.emptyBody, { color: C.textMuted }]}>
                {lang === "fr"
                  ? "Essaie de changer la ville ou les filtres."
                  : "Try changing the city or your filters."}
              </Text>
              {activeFilterCount > 0 && (
                <TouchableOpacity
                  onPress={() => { setFilters(DEFAULT_FILTERS); setSelectedCategory(""); }}
                  style={[s.emptyBtn, { backgroundColor: C.lavender }]}
                >
                  <Text style={s.emptyBtnText}>{lang === "fr" ? "Réinitialiser les filtres" : "Reset filters"}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

        </Animated.View>
      </ScrollView>

      {/* ── Filter bottom sheet ───────────────────────────────────────────── */}
      <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
        <TouchableOpacity activeOpacity={1} style={[s.backdrop]} onPress={() => setFilterOpen(false)}>
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {}}
            style={[s.sheet, { backgroundColor: C.bg, paddingBottom: insets.bottom + 8 }]}
          >
            <View style={[s.handle, { backgroundColor: C.border }]} />
            <Text style={[s.sheetTitle, { color: C.text }]}>
              {lang === "fr" ? "Filtres" : "Filters"}
            </Text>
            <Text style={[s.sheetSub, { color: C.textMuted }]}>
              {lang === "fr" ? "Affinez votre recherche" : "Refine your search"}
            </Text>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={[s.sheetLabel, { color: C.text }]}>
                {lang === "fr" ? "Catégories d’événements" : "Event categories"}
              </Text>
              <View style={s.chipRow} testID="home-event-category-filters">
                <CategoryPill categoryKey="" selected={!draftCategory} onPress={() => setDraftCategory("")} />
                {configEventCategories.map((category) => (
                  <CategoryPill
                    key={category.key}
                    categoryKey={category.key}
                    selected={draftCategory === category.key}
                    onPress={() => setDraftCategory(category.key)}
                  />
                ))}
              </View>
              <Text style={[s.sheetLabel, { color: C.text }]}>{lang === "fr" ? "Quand" : "When"}</Text>
              <View style={s.chipRow}>
                {([
                  { key: "all",   fr: "Toutes les dates", en: "All dates" },
                  { key: "today", fr: "Aujourd'hui",       en: "Today" },
                  { key: "week",  fr: "Cette semaine",     en: "This week" },
                  { key: "month", fr: "Ce mois-ci",        en: "This month" },
                ] as const).map((o) => (
                  <Chip
                    key={o.key}
                    label={lang === "fr" ? o.fr : o.en}
                    active={draftFilters.dateRange === o.key}
                    onPress={() => setDraftFilters({ ...draftFilters, dateRange: o.key })}
                    C={C}
                  />
                ))}
              </View>
              <Text style={[s.sheetLabel, { color: C.text }]}>{lang === "fr" ? "Trier par" : "Sort by"}</Text>
              <View style={s.chipRow}>
                {([
                  { key: "dateAsc",  fr: "Date ↑", en: "Date ↑" },
                  { key: "dateDesc", fr: "Date ↓", en: "Date ↓" },
                ] as const).map((o) => (
                  <Chip
                    key={o.key}
                    label={lang === "fr" ? o.fr : o.en}
                    active={draftFilters.sort === o.key}
                    onPress={() => setDraftFilters({ ...draftFilters, sort: o.key })}
                    C={C}
                  />
                ))}
              </View>
            </ScrollView>

            <View style={s.sheetActions}>
              <TouchableOpacity style={[s.btnSec, { borderColor: C.border, backgroundColor: C.card }]} onPress={resetFilters}>
                <Text style={[s.btnSecText, { color: C.text }]}>{lang === "fr" ? "Réinitialiser" : "Reset"}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.btnPrim, { backgroundColor: C.lavender }]} onPress={applyFilters}>
                <Text style={s.btnPrimText}>{lang === "fr" ? "Appliquer" : "Apply"}</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1 },
  allEventsLink: {
    marginHorizontal: 20, marginBottom: 28, padding: 20, borderWidth: 1, borderRadius: 20,
    flexDirection: "row", alignItems: "center", gap: 14,
  },
  allEventsLinkText: { flex: 1, gap: 5 },
  allEventsLinkTitle: { fontFamily: Fonts.bold, fontSize: FontSize.md },
  allEventsLinkSubtitle: { fontFamily: Fonts.regular, fontSize: FontSize.sm, lineHeight: 20 },

  /* Header */
  header: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  greetingCol: { gap: 2 },
  greeting: {
    fontFamily: Fonts.medium,
    fontSize: FontSize.sm,
    letterSpacing: LetterSpacing.wide,
  },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerActionBtn: {
    width: 36, height: 36, borderRadius: 18, borderWidth: 1,
    alignItems: "center", justifyContent: "center",
  },
  locationBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    maxWidth: 180,
  },
  locationBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  headerBadge: {
    position: "absolute", top: -3, right: -3,
    minWidth: 16, height: 16, borderRadius: 8,
    alignItems: "center", justifyContent: "center",
    paddingHorizontal: 3,
  },
  headerBadgeText: {
    fontSize: 9, fontFamily: "Inter_700Bold", color: "#fff",
  },

  /* AI Assistant button — pill style to stand out from round action buttons */
  aiBtn: {
    width: 36, height: 36, borderRadius: 18, borderWidth: 1,
    alignItems: "center", justifyContent: "center",
  },

  /* Filter strip below carousel */
  filterStrip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    marginBottom: 20,
    gap: 8,
  },
  filterStripBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  filterStripText: {
    fontFamily: Fonts.semiBold,
    fontSize: FontSize.sm,
    letterSpacing: LetterSpacing.normal,
  },

  /* Search bar */
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    marginBottom: 12,
  },
  searchText: {
    flex: 1,
    fontFamily: Fonts.regular,
    fontSize: FontSize.base,
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  filterCount: {
    fontFamily: Fonts.bold,
    fontSize: FontSize.xs,
    color: "#fff",
  },

  /* Categories */
  catList: { gap: 8, paddingBottom: 2, paddingRight: 20 },

  /* Scroll */
  scroll: { flex: 1 },
  scrollContent: { paddingTop: 14 },

  /* Carousel */
  carouselWrap: { marginBottom: 28, paddingHorizontal: 0 },

  /* Sections */
  section: { marginBottom: 28 },
  hList: { gap: 12, paddingHorizontal: 14 },
  vList: { paddingHorizontal: 14, gap: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },

  /* Charger plus */
  loadMore: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginHorizontal: 14, marginTop: 12, paddingVertical: 14, borderRadius: 14, borderWidth: 1 },
  loadMoreText: { fontFamily: Fonts.semiBold, fontSize: FontSize.sm },

  /* Empty */
  empty: { alignItems: "center", paddingHorizontal: 32, paddingVertical: 48, gap: 12 },
  emptyIconWrap: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  emptyTitle: { fontFamily: Fonts.bold, fontSize: FontSize.lg, textAlign: "center", letterSpacing: LetterSpacing.tight },
  emptyBody: { fontFamily: Fonts.regular, fontSize: FontSize.base, textAlign: "center", lineHeight: FontSize.base * 1.55 },
  emptyBtn: { borderRadius: 14, paddingHorizontal: 20, paddingVertical: 12, marginTop: 4 },
  emptyBtnText: { fontFamily: Fonts.bold, fontSize: FontSize.base, color: "#fff" },

  /* Filter sheet */
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 16, maxHeight: "85%" },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 14 },
  sheetTitle: { fontFamily: Fonts.bold, fontSize: FontSize.xl, marginBottom: 2, letterSpacing: LetterSpacing.tight },
  sheetSub: { fontFamily: Fonts.regular, fontSize: FontSize.sm, marginBottom: 20 },
  sheetLabel: { fontFamily: Fonts.semiBold, fontSize: FontSize.xs, letterSpacing: LetterSpacing.widest, textTransform: "uppercase", marginBottom: 10, marginTop: 16 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sheetActions: { flexDirection: "row", gap: 10, paddingTop: 20, paddingBottom: 4, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 20 },
  btnSec: { flex: 1, paddingVertical: 14, borderRadius: 14, borderWidth: 1, alignItems: "center" },
  btnSecText: { fontFamily: Fonts.semiBold, fontSize: FontSize.base },
  btnPrim: { flex: 2, paddingVertical: 14, borderRadius: 14, alignItems: "center" },
  btnPrimText: { fontFamily: Fonts.bold, fontSize: FontSize.base, color: "#fff" },
});
