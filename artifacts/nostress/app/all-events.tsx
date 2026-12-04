import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import { safePush } from "@/lib/navigation";
import { useApp, useColors } from "@/context/AppContext";
import { eventCategoryLabel } from "@/lib/eventCategoryLabel";
import { EventCard } from "@/components/EventCard";
import { API_BASE } from "@/lib/apiBase";
import { parseDateLocal } from "@/lib/formatDate";

const DISTANCE_OPTIONS = [2, 5, 10, 25, 50];

export default function AllEventsScreen() {
  const C = useColors();
  const { lang, configCountries, configCities, configEventCategories, refreshConfig } = useApp();
  const insets = useSafeAreaInsets();
  const isFr = lang === "fr";
  const styles = useMemo(() => makeStyles(C), [C]);
  const initialFilters = useLocalSearchParams<{
    city?: string; category?: string; dateRange?: string; priceMode?: string; sort?: string;
  }>();

  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const requestId = useRef(0);

  const [city, setCity] = useState(initialFilters.city ?? "");
  const [country, setCountry] = useState("");
  const [quartier, setQuartier] = useState("");
  const [category, setCategory] = useState(initialFilters.category ?? "");
  const [dateRange, setDateRange] = useState(
    ["today", "week", "month"].includes(initialFilters.dateRange ?? "") ? initialFilters.dateRange! : "all",
  );
  const [priceMode, setPriceMode] = useState(
    ["free", "paid"].includes(initialFilters.priceMode ?? "") ? initialFilters.priceMode! : "all",
  );
  const [sort, setSort] = useState(
    ["dateDesc", "priceAsc", "priceDesc"].includes(initialFilters.sort ?? "") ? initialFilters.sort! : "dateAsc",
  );
  const [radiusKm, setRadiusKm] = useState<number | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (country) n++;
    if (city) n++;
    if (quartier) n++;
    if (category) n++;
    if (coords && radiusKm) n++;
    if (dateRange !== "all") n++;
    if (priceMode !== "all") n++;
    if (sort !== "dateAsc") n++;
    return n;
  }, [country, city, quartier, category, coords, radiusKm, dateRange, priceMode, sort]);

  const resetFilters = useCallback(() => {
    setCountry("");
    setCity("");
    setQuartier("");
    setCategory("");
    setRadiusKm(null);
    setCoords(null);
    setDateRange("all");
    setPriceMode("all");
    setSort("dateAsc");
  }, []);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadError(false);
    const params = new URLSearchParams();
    if (city.trim()) params.set("city", city.trim());
    if (country.trim()) params.set("country", country.trim());
    if (quartier.trim()) params.set("quartier", quartier.trim());
    if (category) params.set("category", category);
    if (radiusKm && coords) {
      params.set("lat", String(coords.lat));
      params.set("lng", String(coords.lng));
      params.set("radiusKm", String(radiusKm));
    }
    try {
      const r = await fetch(`${API_BASE}/events?${params.toString()}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      if (id === requestId.current) setEvents(Array.isArray(data?.events) ? data.events : []);
    } catch {
      if (id === requestId.current) { setEvents([]); setLoadError(true); }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [city, country, quartier, category, radiusKm, coords]);

  // Use the current filters on focus and ignore stale, slower filter responses.
  useFocusEffect(useCallback(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [load]));

  useFocusEffect(useCallback(() => { void refreshConfig(); }, [refreshConfig]));

  const requestLocation = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      if (!radiusKm) setRadiusKm(5);
    } catch {} finally {
      setLocating(false);
    }
  };

  const mapped = useMemo(() => events.map((e: any) => ({
    id: String(e.id),
    title: e.title || "",
    titleFr: e.titleFr || e.title || "",
    category: e.category || "",
    city: e.city || "",
    venue: e.venue || "",
    date: e.date,
    time: e.time || "",
    description: e.description || "",
    descriptionFr: e.descriptionFr || e.description || "",
    priceFCFA: typeof e.price === "number" ? e.price : 0,
    isFree: !e.price || e.price === 0,
    imageUrl: e.imageUrl || undefined,
    blurhash: e.blurhash ?? null,
    status: "approved" as const,
  })).filter((event) => {
    const date = parseDateLocal(event.date);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (!date || date < today) return false;
    if (dateRange !== "all") {
      const days = dateRange === "today" ? 1 : dateRange === "week" ? 7 : 31;
      const end = new Date(today);
      end.setDate(end.getDate() + days);
      if (date >= end) return false;
    }
    if (priceMode === "free" && !event.isFree) return false;
    if (priceMode === "paid" && event.isFree) return false;
    return true;
  }).sort((left, right) => {
    if (sort === "priceAsc") return left.priceFCFA - right.priceFCFA;
    if (sort === "priceDesc") return right.priceFCFA - left.priceFCFA;
    const dateDifference = (parseDateLocal(left.date)?.getTime() ?? 0) - (parseDateLocal(right.date)?.getTime() ?? 0);
    return sort === "dateDesc" ? -dateDifference : dateDifference;
  }), [events, dateRange, priceMode, sort]);

  return (
    <View style={[styles.root, { paddingTop: Platform.OS === "web" ? 67 : insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={C.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {isFr ? "Tous les événements" : "All events"}
        </Text>
        <TouchableOpacity
          testID="all-events-toggle-filters"
          onPress={() => setFiltersOpen((v) => !v)}
          style={[styles.filterToggle, filtersOpen && styles.filterToggleActive]}
          hitSlop={6}
        >
          <Ionicons name="options-outline" size={16} color={filtersOpen ? C.bg : C.text} />
          <Text style={[styles.filterToggleText, filtersOpen && { color: C.bg }]}>
            {filtersOpen ? (isFr ? "Masquer" : "Hide") : (isFr ? "Filtres" : "Filters")}
          </Text>
          {activeFilterCount > 0 && (
            <View style={styles.filterCountBadge}>
              <Text style={styles.filterCountBadgeText}>{activeFilterCount}</Text>
            </View>
          )}
          <Ionicons name={filtersOpen ? "chevron-up" : "chevron-down"} size={14} color={filtersOpen ? C.bg : C.textMuted} />
        </TouchableOpacity>
      </View>

      {!filtersOpen && activeFilterCount > 0 ? (
        <View style={styles.activeSummary}>
          {country ? <Text style={styles.activeSummaryText}>{country}</Text> : null}
          {city ? <Text style={styles.activeSummaryText}>{city}</Text> : null}
          {quartier ? <Text style={styles.activeSummaryText}>{quartier}</Text> : null}
          {category ? <Text style={styles.activeSummaryText}>{eventCategoryLabel(configEventCategories, category, lang)}</Text> : null}
          {coords && radiusKm ? <Text style={styles.activeSummaryText}>{radiusKm} km</Text> : null}
          <TouchableOpacity onPress={resetFilters} hitSlop={6}>
            <Text style={[styles.activeSummaryText, { color: C.lavender }]}>{isFr ? "Effacer ✕" : "Clear ✕"}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {filtersOpen ? (
      <ScrollView style={{ maxHeight: 320, flexGrow: 0 }} contentContainerStyle={styles.filterCard} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={styles.filterLabel}>{isFr ? "Affiner les événements" : "Refine events"}</Text>
          <TouchableOpacity onPress={resetFilters} testID="all-events-reset-filters" hitSlop={8}>
            <Text style={[styles.locText, { color: C.lavender }]}>{isFr ? "Réinitialiser" : "Reset"}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.filterLabel}>{isFr ? "Quand" : "When"}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[
            ["all", isFr ? "Toutes les dates" : "All dates"],
            ["today", isFr ? "Aujourd’hui" : "Today"],
            ["week", isFr ? "Cette semaine" : "This week"],
            ["month", isFr ? "Ce mois" : "This month"],
          ].map(([key, label]) => (
            <TouchableOpacity key={key} testID={`all-events-date-${key}`} onPress={() => setDateRange(key)} style={[styles.chip, dateRange === key && styles.chipActive]}>
              <Text style={[styles.chipText, dateRange === key && styles.chipTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Text style={styles.filterLabel}>{isFr ? "Prix" : "Price"}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[["all", isFr ? "Tous les prix" : "All prices"], ["free", isFr ? "Gratuit" : "Free"], ["paid", isFr ? "Payant" : "Paid"]].map(([key, label]) => (
            <TouchableOpacity key={key} testID={`all-events-price-${key}`} onPress={() => setPriceMode(key)} style={[styles.chip, priceMode === key && styles.chipActive]}>
              <Text style={[styles.chipText, priceMode === key && styles.chipTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Text style={styles.filterLabel}>{isFr ? "Trier" : "Sort"}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {[
            ["dateAsc", isFr ? "Date croissante" : "Soonest first"],
            ["dateDesc", isFr ? "Date décroissante" : "Latest first"],
            ["priceAsc", isFr ? "Prix croissant" : "Lowest price"],
            ["priceDesc", isFr ? "Prix décroissant" : "Highest price"],
          ].map(([key, label]) => (
            <TouchableOpacity key={key} testID={`all-events-sort-${key}`} onPress={() => setSort(key)} style={[styles.chip, sort === key && styles.chipActive]}>
              <Text style={[styles.chipText, sort === key && styles.chipTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Text style={styles.filterLabel}>{isFr ? "Pays" : "Country"}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 6 }}>
          <TouchableOpacity
            onPress={() => { setCountry(""); setCity(""); }}
            style={[styles.chip, country === "" && styles.chipActive]}
          >
            <Text style={[styles.chipText, country === "" && styles.chipTextActive]}>
              {isFr ? "Tous" : "All"}
            </Text>
          </TouchableOpacity>
          {configCountries.map((co) => (
            <TouchableOpacity
              key={co.code}
              onPress={() => {
                const next = country === co.name ? "" : co.name;
                setCountry(next);
                setCity("");
              }}
              style={[styles.chip, country === co.name && styles.chipActive]}
            >
              <Text style={[styles.chipText, country === co.name && styles.chipTextActive]}>
                {co.emoji} {co.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <Text style={styles.filterLabel}>{isFr ? "Ville" : "City"}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 6 }}>
          <TouchableOpacity
            onPress={() => setCity("")}
            style={[styles.chip, city === "" && styles.chipActive]}
          >
            <Text style={[styles.chipText, city === "" && styles.chipTextActive]}>
              {isFr ? "Toutes" : "All"}
            </Text>
          </TouchableOpacity>
          {configCities.filter((ci) => !country || ci.countryName === country).map((ci) => (
            <TouchableOpacity
              key={ci.slug}
              onPress={() => setCity(city === ci.name ? "" : ci.name)}
              style={[styles.chip, city === ci.name && styles.chipActive]}
            >
              <Text style={[styles.chipText, city === ci.name && styles.chipTextActive]}>
                {ci.emoji} {ci.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <Text style={styles.filterLabel}>{isFr ? "Quartier" : "Neighborhood"}</Text>
        <TextInput
          style={styles.input}
          placeholder={isFr ? "Ex: Agoè, Bè, Tokoin..." : "Ex: Downtown, Midtown..."}
          placeholderTextColor="#888"
          value={quartier}
          onChangeText={setQuartier}
          returnKeyType="search"
          onSubmitEditing={() => load()}
          clearButtonMode="while-editing"
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 8 }}>
          <TouchableOpacity
            onPress={() => setCategory("")}
            style={[styles.chip, category === "" && styles.chipActive]}
          >
            <Text style={[styles.chipText, category === "" && styles.chipTextActive]}>
              {isFr ? "Toutes catégories" : "All categories"}
            </Text>
          </TouchableOpacity>
          {configEventCategories.map((c) => (
            <TouchableOpacity
              key={c.key}
              testID={`all-events-category-${c.key}`}
              accessibilityRole="button"
              accessibilityState={{ selected: category === c.key }}
              onPress={() => setCategory(category === c.key ? "" : c.key)}
              style={[styles.chip, category === c.key && styles.chipActive]}
            >
              <Text style={[styles.chipText, category === c.key && styles.chipTextActive]}>
                {eventCategoryLabel(configEventCategories, c.key, lang)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.distanceRow}>
          <TouchableOpacity onPress={requestLocation} style={styles.locBtn} disabled={locating}>
            {locating ? (
              <ActivityIndicator color={C.lavender} size="small" />
            ) : (
              <Ionicons name={coords ? "locate" : "locate-outline"} size={16} color={C.lavender} />
            )}
            <Text style={styles.locText}>
              {coords
                ? (isFr ? "Position activée" : "Location on")
                : (isFr ? "Filtrer par distance" : "Filter by distance")}
            </Text>
          </TouchableOpacity>
          {coords && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {DISTANCE_OPTIONS.map((km) => (
                <TouchableOpacity
                  key={km}
                  onPress={() => setRadiusKm(radiusKm === km ? null : km)}
                  style={[styles.chip, radiusKm === km && styles.chipActive]}
                >
                  <Text style={[styles.chipText, radiusKm === km && styles.chipTextActive]}>{km} km</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>
      </ScrollView>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={C.lavender} />
        </View>
      ) : loadError ? (
        <View style={styles.center} testID="all-events-error">
          <Ionicons name="cloud-offline-outline" size={32} color={C.textMuted} />
          <Text style={[styles.emptyText, { color: C.textMuted }]}>
            {isFr ? "Impossible de charger les événements. Vérifiez votre connexion." : "Unable to load events. Check your connection."}
          </Text>
          <TouchableOpacity onPress={() => void load()} testID="all-events-retry" style={styles.locBtn}>
            <Text style={styles.locText}>{isFr ? "Réessayer" : "Try again"}</Text>
          </TouchableOpacity>
        </View>
      ) : mapped.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="calendar-outline" size={32} color={C.textMuted} />
          <Text style={[styles.emptyText, { color: C.textMuted }]}>
            {isFr ? "Aucun événement trouvé." : "No events found."}
          </Text>
        </View>
      ) : (
        <FlatList
          data={mapped}
          keyExtractor={(e) => e.id}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 100, gap: 12 }}
          renderItem={({ item }) => (
            <EventCard event={item as any} onPress={() => safePush(`/event/${item.id}`)} />
          )}
        />
      )}
    </View>
  );
}

const makeStyles = (C: any) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: C.border, justifyContent: "space-between",
  },
  iconBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 16, fontFamily: "Inter_700Bold", color: C.text, flex: 1, textAlign: "center" },
  filterToggle: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16,
    borderWidth: 1, borderColor: C.border, backgroundColor: C.card,
  },
  filterToggleActive: { backgroundColor: C.lavender, borderColor: C.lavender },
  filterToggleText: { fontSize: 12, color: C.text, fontFamily: "Inter_600SemiBold" },
  filterCountBadge: {
    minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4,
    backgroundColor: C.gold, alignItems: "center", justifyContent: "center",
  },
  filterCountBadgeText: { color: C.bg, fontSize: 9, fontFamily: "Inter_700Bold" },
  activeSummary: {
    flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center",
    paddingHorizontal: 16, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.card,
  },
  activeSummaryText: { fontSize: 12, color: C.textMuted, fontFamily: "Inter_500Medium" },
  filterCard: { padding: 12, gap: 6, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.card },
  filterLabel: { fontSize: 11, color: C.textMuted, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 },
  row: { flexDirection: "row", gap: 8 },
  input: {
    backgroundColor: C.bg, color: C.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
    borderWidth: 1, borderColor: C.border, fontSize: 14,
  },
  chip: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18,
    backgroundColor: C.bg, borderWidth: 1, borderColor: C.border,
  },
  chipActive: { backgroundColor: C.lavender, borderColor: C.lavender },
  chipText: { fontSize: 12, color: C.text, fontFamily: "Inter_600SemiBold" },
  chipTextActive: { color: "#fff" },
  distanceRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  locBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 18, borderWidth: 1, borderColor: C.lavender, backgroundColor: C.lavender + "10",
  },
  locText: { fontSize: 12, color: C.lavender, fontFamily: "Inter_600SemiBold" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 32 },
  emptyText: { fontSize: 14 },
});
