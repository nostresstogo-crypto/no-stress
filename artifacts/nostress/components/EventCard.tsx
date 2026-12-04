import React, { useMemo, useRef, useCallback } from "react";
import {
  Animated,
  Dimensions,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useT, useApp, useColors } from "@/context/AppContext";
import { ColorPalette } from "@/constants/colors";
import { formatDateLocalized } from "@/lib/formatDate";
import { Fonts, FontSize, LetterSpacing } from "@/constants/typography";
import { ResilientImage } from "@/components/common/ResilientImage";
import { eventCategoryLabel } from "@/lib/eventCategoryLabel";

const { width } = Dimensions.get("window");
const CARD_WIDTH = width * 0.72;
const UP_IMG = Math.max(96, Math.min(132, Math.round(width * 0.32)));

interface TicketType {
  id: string;
  name: string;
  nameFr?: string;
  price: number;
  currency: string;
  available?: number;
}

interface Event {
  id: string;
  title?: string | null;
  titleFr?: string | null;
  date?: string | null;
  time?: string | null;
  venue?: string | null;
  city?: string | null;
  category?: string | null;
  imageUrl?: string | null;
  blurhash?: string | null;
  price?: number | null;
  priceFCFA?: number | null;
  currency?: string | null;
  status?: string;
  ticketTypes?: TicketType[];
}

export type EventCardVariant = "default" | "horizontal" | "homeCompact" | "homePoster" | "homeUpcoming";

interface EventCardProps {
  event: Event;
  onPress: () => void;
  /** @deprecated Use variant="horizontal" instead */
  horizontal?: boolean;
  variant?: EventCardVariant;
  /** Distance in km, shown on homePoster only when provided (0 is valid). */
  distanceKm?: number | null;
  testID?: string;
}

function formatDistance(km: number): string {
  if (km < 1) return `${Math.max(0, Math.round(km * 1000))} m`;
  return `${km < 10 ? km.toFixed(1).replace(".0", "") : Math.round(km)} km`;
}

function makeStyles(C: ColorPalette) {
  return StyleSheet.create({
    // ── default / horizontal ──────────────────────────────────────────────
    card: {
      backgroundColor: C.card,
      borderRadius: 16,
      overflow: "hidden",
      borderWidth: 1,
      borderColor: C.border,
    },
    fullCard: { marginBottom: 12 },
    imageContainer: { position: "relative", height: 160 },
    image: { width: "100%", height: "100%" },
    imagePlaceholder: {
      backgroundColor: C.card2,
      alignItems: "center",
      justifyContent: "center",
    },
    favBtn: {
      position: "absolute",
      top: 10,
      right: 10,
      padding: 6,
    },
    info: { padding: 12, gap: 4 },
    category: { fontSize: 10, fontFamily: "Inter_600SemiBold", color: C.lavender, letterSpacing: 1 },
    title: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: C.text, marginTop: 2 },
    row: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
    meta: { fontSize: 12, fontFamily: "Inter_400Regular", color: C.textMuted, flexShrink: 1 },
    dot: { color: C.textMuted, fontSize: 12 },
    footer: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 6 },
    price: { fontSize: 14, fontFamily: "Inter_700Bold", color: C.gold },

    // ── homeCompact (no white surface) ─────────────────────────────────────
    compactCard: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 14,
      minHeight: 76,
      gap: 12,
    },
    compactImg: {
      width: 76,
      height: 76,
      borderRadius: 14,
      overflow: "hidden",
      backgroundColor: C.card2,
    },
    compactImgPlaceholder: {
      backgroundColor: C.card2,
      alignItems: "center",
      justifyContent: "center",
    },
    compactCatBadge: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: 6,
      paddingTop: 10,
      paddingBottom: 4,
    },
    compactCatText: {
      fontFamily: Fonts.bold,
      fontSize: 8,
      color: C.white,
      letterSpacing: LetterSpacing.wider,
    },
    compactInfo: {
      flex: 1,
      paddingVertical: 4,
      gap: 4,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: C.border,
      alignSelf: "stretch",
      justifyContent: "center",
    },
    compactTitle: {
      fontFamily: Fonts.bold,
      fontSize: FontSize.base,
      color: C.text,
      lineHeight: FontSize.base * 1.3,
      letterSpacing: LetterSpacing.tight,
    },
    compactRow: { flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" },
    compactDateText: { fontFamily: Fonts.semiBold, fontSize: FontSize.sm, color: C.lavender },
    compactMeta: { fontFamily: Fonts.medium, fontSize: FontSize.sm, color: C.textMuted, flexShrink: 1 },
    compactFavBtn: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      alignSelf: "center",
    },

    // ── homeUpcoming ─────────────────────────────────────────────────────
    upCard: {
      flexDirection: "row",
      backgroundColor: C.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: C.border,
      padding: 10,
      gap: 12,
      marginBottom: 12,
      marginHorizontal: 6,
      shadowColor: C.shadow,
      shadowOpacity: C.isDark ? 0.35 : 0.08,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 2,
    },
    upImg: {
      width: UP_IMG,
      height: UP_IMG * 1.15,
      borderRadius: 16,
      overflow: "hidden",
      backgroundColor: C.card2,
    },
    upInfo: { flex: 1, minWidth: 0, justifyContent: "center", gap: 6, paddingVertical: 2 },
    upTitle: {
      fontFamily: Fonts.extraBold,
      fontSize: FontSize.lg,
      lineHeight: FontSize.lg * 1.25,
      color: C.text,
      letterSpacing: LetterSpacing.tight,
    },
    upRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    upDate: { fontFamily: Fonts.bold, fontSize: FontSize.base, color: C.lavender, flexShrink: 1 },
    upMeta: { fontFamily: Fonts.medium, fontSize: FontSize.base, color: C.textMuted, flexShrink: 1 },
    upFavBtn: {
      position: "absolute",
      top: 6,
      right: 6,
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(10,8,28,0.5)",
    },

    // ── homePoster ───────────────────────────────────────────────────────
    posterCard: {
      width: CARD_WIDTH,
      height: CARD_WIDTH * 1.22,
      borderRadius: 22,
      overflow: "hidden",
      backgroundColor: C.card2,
      shadowColor: C.shadow,
      shadowOpacity: C.isDark ? 0.5 : 0.18,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 5,
    },
    posterTop: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      padding: 10,
    },
    posterChip: {
      backgroundColor: "rgba(10,8,28,0.58)",
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      maxWidth: CARD_WIDTH * 0.6,
    },
    posterChipText: {
      fontFamily: Fonts.bold,
      fontSize: FontSize.xs,
      color: C.white,
      letterSpacing: LetterSpacing.wider,
    },
    posterFavBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(10,8,28,0.45)",
    },
    posterBottom: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: 14,
      paddingBottom: 14,
      paddingTop: 70,
      gap: 5,
    },
    posterTitle: {
      fontFamily: Fonts.extraBold,
      fontSize: FontSize.xl,
      lineHeight: FontSize.xl * 1.2,
      color: C.white,
      letterSpacing: LetterSpacing.tight,
      textShadowColor: "rgba(0,0,0,0.45)",
      textShadowRadius: 6,
    },
    posterRow: { flexDirection: "row", alignItems: "center", gap: 5 },
    posterMeta: {
      fontFamily: Fonts.semiBold,
      fontSize: FontSize.sm,
      color: "rgba(255,255,255,0.92)",
      flexShrink: 1,
    },
    posterDot: { color: "rgba(255,255,255,0.6)", fontSize: FontSize.sm },
    posterDistance: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: "rgba(255,255,255,0.18)",
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 3,
      marginLeft: "auto",
    },
  });
}

export function EventCard({ event, onPress, horizontal = false, variant, distanceKm, testID }: EventCardProps) {
  const t = useT();
  const C = useColors();
  const { lang, isFavorite, toggleFavorite, configEventCategories } = useApp();
  const styles = useMemo(() => makeStyles(C), [C]);

  // Resolve variant: explicit variant prop takes priority; fall back to horizontal bool for compat
  const resolvedVariant: EventCardVariant =
    variant ?? (horizontal ? "horizontal" : "default");

  const safeTitle =
    (lang === "fr" ? event.titleFr || event.title : event.title || event.titleFr) || "";
  const safeCategory = eventCategoryLabel(configEventCategories, event.category || "", lang).toUpperCase();
  const safeVenue = event.venue || "";
  const safeCity = event.city || "";
  const safeLocation = [safeVenue, safeCity].filter(Boolean).join(", ");

  const formattedDate = (() => {
    if (!event.date) return "";
    return formatDateLocalized(event.date, lang === "fr" ? "fr" : "en", { short: true });
  })();

  const fav = isFavorite(event.id);

  const heartScale = useRef(new Animated.Value(1)).current;

  const handleToggleFavorite = useCallback(() => {
    if (!fav) {
      // Animate scale-up when adding to favorites
      Animated.sequence([
        Animated.spring(heartScale, {
          toValue: 1.4,
          useNativeDriver: true,
          speed: 40,
          bounciness: 12,
        }),
        Animated.spring(heartScale, {
          toValue: 1,
          useNativeDriver: true,
          speed: 30,
          bounciness: 6,
        }),
      ]).start();
    } else {
      // Animate scale-down when removing from favorites
      Animated.sequence([
        Animated.spring(heartScale, {
          toValue: 0.75,
          useNativeDriver: true,
          speed: 40,
          bounciness: 0,
        }),
        Animated.spring(heartScale, {
          toValue: 1,
          useNativeDriver: true,
          speed: 20,
          bounciness: 4,
        }),
      ]).start();
    }
    toggleFavorite(event.id);
  }, [fav, heartScale, toggleFavorite, event.id]);

  const favLabel = fav
    ? (lang === "fr" ? "Retirer des favoris" : "Remove from favorites")
    : (lang === "fr" ? "Ajouter aux favoris" : "Add to favorites");

  // ── homePoster variant ────────────────────────────────────────────────────
  if (resolvedVariant === "homePoster") {
    const hasDistance = typeof distanceKm === "number" && Number.isFinite(distanceKm);
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.9}
        style={styles.posterCard}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={[safeTitle, formattedDate, event.time, safeLocation].filter(Boolean).join(", ")}
      >
        <ResilientImage
          uri={event.imageUrl}
          blurhash={event.blurhash}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          placeholderKind="event"
          fallbackIconSize={36}
          debugContext="EventCard.homePoster"
          thumbWidth={480}
          thumbHeight={600}
        />
        <LinearGradient
          colors={["rgba(8,6,24,0.45)", "rgba(8,6,24,0)"]}
          style={[StyleSheet.absoluteFill, { bottom: "70%" }]}
          pointerEvents="none"
        />
        <View style={styles.posterTop}>
          {safeCategory ? (
            <View style={styles.posterChip}>
              <Text style={styles.posterChipText} numberOfLines={1}>{safeCategory}</Text>
            </View>
          ) : <View />}
          <TouchableOpacity
            style={styles.posterFavBtn}
            onPress={handleToggleFavorite}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            testID={testID ? `${testID}-fav` : undefined}
            accessibilityLabel={favLabel}
            accessibilityRole="togglebutton"
            accessibilityState={{ checked: fav }}
          >
            <Animated.View style={{ transform: [{ scale: heartScale }] }}>
              <Ionicons name={fav ? "heart" : "heart-outline"} size={20} color={fav ? "#E05C5C" : C.white} />
            </Animated.View>
          </TouchableOpacity>
        </View>
        <LinearGradient
          colors={["rgba(8,6,24,0)", "rgba(8,6,24,0.72)", "rgba(8,6,24,0.94)"]}
          locations={[0, 0.45, 1]}
          style={styles.posterBottom}
          pointerEvents="none"
        >
          <Text style={styles.posterTitle} numberOfLines={2}>{safeTitle}</Text>
          {formattedDate ? (
            <View style={styles.posterRow}>
              <Ionicons name="calendar-outline" size={13} color={C.white} />
              <Text style={styles.posterMeta}>{formattedDate}</Text>
              {event.time ? (
                <>
                  <Text style={styles.posterDot}>·</Text>
                  <Ionicons name="time-outline" size={13} color={C.white} />
                  <Text style={styles.posterMeta}>{event.time}</Text>
                </>
              ) : null}
            </View>
          ) : null}
          {safeLocation || hasDistance ? (
            <View style={styles.posterRow}>
              {safeLocation ? (
                <>
                  <Ionicons name="location-outline" size={13} color={C.white} />
                  <Text style={styles.posterMeta} numberOfLines={1}>{safeLocation}</Text>
                </>
              ) : null}
              {hasDistance ? (
                <View style={styles.posterDistance}>
                  <Ionicons name="navigate" size={11} color={C.white} />
                  <Text style={[styles.posterMeta, { fontFamily: Fonts.bold }]}>{formatDistance(distanceKm as number)}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </LinearGradient>
      </TouchableOpacity>
    );
  }

  // ── homeUpcoming variant ──────────────────────────────────────────────────
  if (resolvedVariant === "homeUpcoming") {
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.85}
        style={styles.upCard}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={[safeTitle, formattedDate, event.time, safeLocation].filter(Boolean).join(", ")}
      >
        <View style={styles.upImg}>
          <ResilientImage
            uri={event.imageUrl}
            blurhash={event.blurhash}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            placeholderKind="event"
            fallbackIconSize={30}
            debugContext="EventCard.homeUpcoming"
            thumbWidth={280}
            thumbHeight={320}
          />
          {safeCategory ? (
            <LinearGradient
              colors={["rgba(8,6,24,0)", "rgba(8,6,24,0.85)"]}
              style={styles.compactCatBadge}
              pointerEvents="none"
            >
              <Text style={[styles.compactCatText, { fontSize: FontSize.xs }]} numberOfLines={1}>{safeCategory}</Text>
            </LinearGradient>
          ) : null}
          <TouchableOpacity
            style={styles.upFavBtn}
            onPress={handleToggleFavorite}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            testID={testID ? `${testID}-fav` : undefined}
            accessibilityLabel={favLabel}
            accessibilityRole="togglebutton"
            accessibilityState={{ checked: fav }}
          >
            <Animated.View style={{ transform: [{ scale: heartScale }] }}>
              <Ionicons name={fav ? "heart" : "heart-outline"} size={18} color={fav ? "#E05C5C" : C.white} />
            </Animated.View>
          </TouchableOpacity>
        </View>
        <View style={styles.upInfo}>
          <Text style={styles.upTitle} numberOfLines={3}>{safeTitle}</Text>
          {formattedDate ? (
            <View style={styles.upRow}>
              <Ionicons name="calendar-outline" size={15} color={C.lavender} />
              <Text style={styles.upDate} numberOfLines={1}>{formattedDate}</Text>
            </View>
          ) : null}
          {event.time ? (
            <View style={styles.upRow}>
              <Ionicons name="time-outline" size={15} color={C.textMuted} />
              <Text style={styles.upMeta} numberOfLines={1}>{event.time}</Text>
            </View>
          ) : null}
          {safeLocation ? (
            <View style={styles.upRow}>
              <Ionicons name="location-outline" size={15} color={C.textMuted} />
              <Text style={styles.upMeta} numberOfLines={2}>{safeLocation}</Text>
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  }

  // ── homeCompact variant ───────────────────────────────────────────────────
  if (resolvedVariant === "homeCompact") {
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.7}
        style={styles.compactCard}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={[safeTitle, formattedDate, event.time, safeLocation].filter(Boolean).join(", ")}
      >
        <View style={styles.compactImg}>
          <ResilientImage
            uri={event.imageUrl}
            blurhash={event.blurhash}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            placeholderKind="event"
            fallbackIconSize={24}
            debugContext="EventCard.homeCompact"
            thumbWidth={80}
            thumbHeight={80}
          />
          {safeCategory ? (
            <LinearGradient
              colors={["rgba(8,6,24,0)", "rgba(8,6,24,0.85)"]}
              style={styles.compactCatBadge}
              pointerEvents="none"
            >
              <Text style={styles.compactCatText} numberOfLines={1}>{safeCategory}</Text>
            </LinearGradient>
          ) : null}
        </View>

        <View style={styles.compactInfo}>
          <Text style={styles.compactTitle} numberOfLines={2}>{safeTitle}</Text>
          {formattedDate ? (
            <View style={styles.compactRow}>
              <Ionicons name="calendar-outline" size={12} color={C.lavender} />
              <Text style={styles.compactDateText}>{formattedDate}</Text>
              {event.time ? (
                <>
                  <Text style={styles.compactMeta}>·</Text>
                  <Text style={styles.compactDateText}>{event.time}</Text>
                </>
              ) : null}
            </View>
          ) : null}
          {safeLocation ? (
            <View style={styles.compactRow}>
              <Ionicons name="location-outline" size={12} color={C.textMuted} />
              <Text style={styles.compactMeta} numberOfLines={1}>{safeLocation}</Text>
            </View>
          ) : null}
        </View>

        <TouchableOpacity
          style={styles.compactFavBtn}
          onPress={handleToggleFavorite}
          testID={testID ? `${testID}-fav` : undefined}
          accessibilityLabel={favLabel}
          accessibilityRole="togglebutton"
          accessibilityState={{ checked: fav }}
        >
          <Animated.View style={{ transform: [{ scale: heartScale }] }}>
            <Ionicons name={fav ? "heart" : "heart-outline"} size={20} color={fav ? "#E05C5C" : C.textMuted} />
          </Animated.View>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  }

  // ── default / horizontal ──────────────────────────────────────────────────
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[styles.card, resolvedVariant === "horizontal" ? { width: CARD_WIDTH } : styles.fullCard]}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={safeTitle}
    >
      <View style={styles.imageContainer}>
        <ResilientImage
          uri={event.imageUrl}
          blurhash={event.blurhash}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          placeholderKind="event"
          fallbackIconSize={32}
          debugContext="EventCard.default"
          thumbWidth={480}
          thumbHeight={320}
        />
        <TouchableOpacity
          style={styles.favBtn}
          onPress={handleToggleFavorite}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityLabel={fav
            ? (lang === "fr" ? "Retirer des favoris" : "Remove from favorites")
            : (lang === "fr" ? "Ajouter aux favoris" : "Add to favorites")}
          accessibilityRole="togglebutton"
          accessibilityState={{ checked: fav }}
        >
          <Animated.View style={{ transform: [{ scale: heartScale }] }}>
            <Ionicons
              name={fav ? "heart" : "heart-outline"}
              size={20}
              color={fav ? "#E05C5C" : C.white}
            />
          </Animated.View>
        </TouchableOpacity>
      </View>

      <View style={styles.info}>
        {safeCategory ? (
          <Text style={styles.category} numberOfLines={1}>
            {safeCategory}
          </Text>
        ) : null}
        <Text style={styles.title} numberOfLines={2}>{safeTitle}</Text>
        <View style={styles.row}>
          <Ionicons name="calendar-outline" size={12} color={C.textMuted} />
          <Text style={styles.meta}>{formattedDate}</Text>
          {event.time ? (
            <>
              <Text style={styles.dot}>·</Text>
              <Ionicons name="time-outline" size={12} color={C.textMuted} />
              <Text style={styles.meta}>{event.time}</Text>
            </>
          ) : null}
        </View>
        {safeLocation ? (
          <View style={styles.row}>
            <Ionicons name="location-outline" size={12} color={C.textMuted} />
            <Text style={styles.meta} numberOfLines={1}>{safeLocation}</Text>
          </View>
        ) : null}
        {/* Price hidden by product decision. */}
      </View>
    </TouchableOpacity>
  );
}
