import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import * as Location from "expo-location";
import { VenueCard } from "@/components/VenueCard";
import { useColors } from "@/context/AppContext";
import { Fonts, FontSize } from "@/constants/typography";
import { safePush } from "@/lib/navigation";
import { nearbyVenues, type Coordinates, type LocatedVenue } from "@/lib/eventDistance";

type NearbyVenue = LocatedVenue & React.ComponentProps<typeof VenueCard>["venue"];

interface Props {
  venues: NearbyVenue[];
  loading: boolean;
  venuesError: boolean;
  onRetry: () => void;
  lang: string;
  refreshKey: number;
}

const RADII = [5, 10, 25, 50];

export function NearbyVenues({ venues, loading, venuesError, onRetry, lang, refreshKey }: Props) {
  const C = useColors();
  const isFr = lang === "fr";
  const [permission, requestPermission, getPermission] = Location.useForegroundPermissions();
  const [position, setPosition] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState(false);
  const [radius, setRadius] = useState(10);
  const generation = useRef(0);

  const locate = useCallback(async () => {
    const request = ++generation.current;
    setLocating(true);
    setError(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const location = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("location_timeout")), 15_000);
        }),
      ]);
      if (request === generation.current) {
        setPosition({ latitude: location.coords.latitude, longitude: location.coords.longitude });
      }
    } catch {
      if (request === generation.current) { setPosition(null); setError(true); }
    } finally {
      if (timer) clearTimeout(timer);
      if (request === generation.current) setLocating(false);
    }
  }, []);

  useEffect(() => () => { generation.current += 1; }, []);

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    void getPermission().then((result) => {
      if (cancelled) return;
      if (result.granted) void locate();
      else { setPosition(null); setLocating(false); }
    }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; generation.current += 1; };
  }, [getPermission, locate, refreshKey]));

  const enableLocation = async () => {
    if (locating) return;
    try {
      setError(false);
      const current = await getPermission();
      if (!current.granted && !current.canAskAgain && Platform.OS !== "web") {
        await Linking.openSettings();
        return;
      }
      const result = current.granted ? current : await requestPermission();
      if (result.granted) await locate();
      else setPosition(null);
    } catch { setError(true); }
  };

  const nearby = useMemo(
    () => position ? nearbyVenues(venues, position, radius) : [],
    [venues, position, radius],
  );

  return (
    <View style={styles.section} testID="home-nearby-venues">
      <View style={styles.heading}>
        <View style={styles.titleRow}>
          <Ionicons name="navigate-outline" size={18} color={C.gold} />
          <Text style={[styles.title, { color: C.text }]}>{isFr ? "Lieux à proximité" : "Nearby venues"}</Text>
        </View>
        {position && !locating ? (
          <TouchableOpacity testID="nearby-refresh-position" onPress={enableLocation} accessibilityLabel={isFr ? "Actualiser ma position" : "Refresh my location"} hitSlop={10}>
            <Ionicons name="locate-outline" size={22} color={C.lavender} />
          </TouchableOpacity>
        ) : null}
      </View>

      {position ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.radii}>
          {RADII.map((km) => (
            <TouchableOpacity
              key={km}
              onPress={() => setRadius(km)}
              testID={`nearby-radius-${km}`}
              accessibilityRole="button"
              accessibilityState={{ selected: radius === km }}
              style={[styles.radius, { backgroundColor: radius === km ? C.lavender : C.card2, borderColor: radius === km ? C.lavender : C.border }]}
            >
              <Text style={[styles.radiusText, { color: radius === km ? C.white : C.textMuted }]}>{km} km</Text>
            </TouchableOpacity>
          ))}
          <Text style={[styles.distanceHint, { color: C.textMuted }]}>{isFr ? "À vol d’oiseau" : "Straight-line distance"}</Text>
        </ScrollView>
      ) : null}

      {locating || (position && loading) ? (
        <View style={[styles.message, { backgroundColor: C.card2 }]}>
          <ActivityIndicator color={C.lavender} />
          <Text style={[styles.messageText, { color: C.textMuted }]}>
            {locating ? (isFr ? "Recherche de votre position…" : "Finding your location…") : (isFr ? "Recherche de lieux…" : "Finding venues…")}
          </Text>
        </View>
      ) : !position ? (
        <View style={[styles.message, { backgroundColor: C.card2 }]}>
          <Ionicons name="location-outline" size={24} color={C.gold} />
          <Text style={[styles.messageText, { color: C.textMuted }]}>
            {error
              ? (isFr ? "Position indisponible. Vérifiez le GPS puis réessayez." : "Location unavailable. Check GPS and try again.")
              : (isFr ? "Activez votre position pour découvrir les lieux près de vous et leur distance." : "Enable location to discover venues near you and their distance.")}
          </Text>
          <TouchableOpacity testID="nearby-enable-location" onPress={enableLocation} accessibilityRole="button" style={[styles.enable, { backgroundColor: C.lavender }]}>
            <Text style={[styles.enableText, { color: C.white }]}>
              {permission && !permission.granted && !permission.canAskAgain && Platform.OS !== "web"
                ? (isFr ? "Ouvrir les réglages" : "Open settings")
                : (isFr ? "Activer ma position" : "Enable my location")}
            </Text>
          </TouchableOpacity>
        </View>
      ) : venuesError ? (
        <View style={[styles.message, { backgroundColor: C.card2 }]} testID="nearby-load-error">
          <Text style={[styles.messageText, { color: C.textMuted }]}>
            {isFr ? "Impossible de charger les lieux à proximité. Vérifiez votre connexion." : "Unable to load nearby venues. Check your connection."}
          </Text>
          <TouchableOpacity onPress={onRetry} style={[styles.enable, { backgroundColor: C.lavender }]}>
            <Text style={[styles.enableText, { color: C.white }]}>{isFr ? "Réessayer" : "Try again"}</Text>
          </TouchableOpacity>
        </View>
      ) : nearby.length ? (
        <FlatList
          horizontal
          data={nearby}
          keyExtractor={(venue) => `nearby-${venue.id}`}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.list}
          initialNumToRender={3}
          maxToRenderPerBatch={4}
          windowSize={5}
          renderItem={({ item }) => (
            <View testID={`nearby-venue-${item.id}`}>
              <VenueCard
                venue={item}
                variant="homePremium"
                onPress={() => safePush(`/venue/api_${String(item.id).replace(/^api_/, "")}`)}
              />
              <Text style={[styles.venueDistance, { color: C.gold }]}>
                {item.distanceKm < 1
                  ? `${Math.round(item.distanceKm * 1000)} m`
                  : `${item.distanceKm.toFixed(1)} km`}
              </Text>
            </View>
          )}
        />
      ) : (
        <View style={[styles.message, { backgroundColor: C.card2 }]} testID="nearby-empty">
          <Ionicons name="compass-outline" size={24} color={C.gold} />
          <Text style={[styles.messageText, { color: C.textMuted }]}>
            {isFr ? `Aucun lieu géolocalisé dans un rayon de ${radius} km. Élargissez le rayon. Les lieux sans coordonnées GPS ne peuvent pas être inclus.` : `No geolocated venues within ${radius} km. Try a larger radius. Venues without GPS coordinates cannot be included.`}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 28 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 14, paddingHorizontal: 20 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  title: { fontFamily: Fonts.bold, fontSize: FontSize.lg, flexShrink: 1 },
  radii: { paddingHorizontal: 20, alignItems: "center", gap: 8, paddingBottom: 14 },
  radius: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderWidth: 1 },
  radiusText: { fontFamily: Fonts.semiBold, fontSize: FontSize.xs },
  distanceHint: { fontFamily: Fonts.regular, fontSize: FontSize.xs, marginLeft: 4 },
  list: { paddingHorizontal: 20, gap: 14 },
  venueDistance: { fontFamily: Fonts.semiBold, fontSize: FontSize.sm, marginTop: 8 },
  message: { marginHorizontal: 20, padding: 20, borderRadius: 20, alignItems: "center", gap: 12 },
  messageText: { fontFamily: Fonts.regular, fontSize: FontSize.sm, lineHeight: 21, textAlign: "center" },
  enable: { paddingVertical: 11, paddingHorizontal: 18, borderRadius: 18 },
  enableText: { fontFamily: Fonts.semiBold, fontSize: FontSize.sm },
});
