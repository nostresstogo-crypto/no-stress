/**
 * PremiumHeroCarousel — Carrousel hero immersif pour l'accueil NoStress.
 *
 * Données : reçues via props (popularEvents ou fallback allEvents).
 * Logique API : aucune — le parent gère les fetch.
 * Animations : auto-scroll 5s, pause au swipe, cleanup garanti.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  Dimensions,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useEventListener } from "expo";
import { VideoView, useVideoPlayer } from "expo-video";
import { useColors } from "@/context/AppContext";
import { ColorPalette } from "@/constants/colors";
import { Fonts, FontSize, LetterSpacing, headingMedium, caption, bodySmall } from "@/constants/typography";
import { formatDateLocalized } from "@/lib/formatDate";
import { safePush } from "@/lib/navigation";
import { ResilientImage } from "@/components/common/ResilientImage";

const { width: SCREEN_W } = Dimensions.get("window");

const CARD_MARGIN   = 16;
const CARD_WIDTH    = SCREEN_W - CARD_MARGIN * 2;
const CARD_HEIGHT   = 290;
const BORDER_RADIUS = 22;
const AUTO_INTERVAL = 5000;

export interface CarouselEvent {
  id: string | number;
  title?: string | null;
  titleFr?: string | null;
  category?: string | null;
  date?: string | null;
  time?: string | null;
  venue?: string | null;
  city?: string | null;
  imageUrl?: string | null;
}

export interface CarouselVenueAd {
  id: string;
  type: "venue-ad";
  venueId: string;
  venueName: string;
  venueCity?: string | null;
  videoUrl: string;
}

export type CarouselItem = CarouselEvent | CarouselVenueAd;

interface Props {
  events: CarouselItem[];
  lang: string;
  isVisible?: boolean;
}

function Dot({ active }: { active: boolean }) {
  const C = useColors();
  return (
    <View
      style={[
        styles.dot,
        active
          ? { width: 22, backgroundColor: "#fff" }
          : { width: 6, backgroundColor: "rgba(255,255,255,0.4)" },
      ]}
    />
  );
}

export function PremiumHeroCarousel({ events, lang, isVisible = true }: Props) {
  const C = useColors();
  const [activeIdx, setActiveIdx] = useState(0);
  const [appState, setAppState] = useState(AppState.currentState);
  const [isFocused, setIsFocused] = useState(true);
  const listRef = useRef<FlatList>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPausedRef = useRef(false);
  const canPlay = appState === "active" && isFocused && isVisible;

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    stopTimer();
    if (events.length <= 1 || !canPlay || isPausedRef.current) return;
    const activeItem = events[activeIdx];
    if (activeItem && "type" in activeItem && activeItem.type === "venue-ad") return;
    timerRef.current = setTimeout(() => {
      const next = (activeIdx + 1) % events.length;
      setActiveIdx(next);
      listRef.current?.scrollToIndex({ index: next, animated: true });
    }, AUTO_INTERVAL);
  }, [activeIdx, canPlay, events, stopTimer]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", setAppState);
    return () => subscription.remove();
  }, []);

  useFocusEffect(useCallback(() => {
    setIsFocused(true);
    return () => setIsFocused(false);
  }, []));

  useEffect(() => {
    startTimer();
    return stopTimer;
  }, [startTimer, stopTimer]);

  useEffect(() => {
    if (activeIdx >= events.length) {
      setActiveIdx(0);
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [activeIdx, events.length]);

  const advanceAfterAd = useCallback(() => {
    if (events.length <= 1) return;
    const next = (activeIdx + 1) % events.length;
    setActiveIdx(next);
    listRef.current?.scrollToIndex({ index: next, animated: true });
  }, [activeIdx, events.length]);

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_W);
    setActiveIdx(Math.max(0, Math.min(idx, events.length - 1)));
    isPausedRef.current = false;
    startTimer();
  };

  if (events.length === 0) {
    return (
      <View style={[styles.emptyWrap, { backgroundColor: C.card2 }]}>
        <Ionicons name="images-outline" size={36} color={C.textMuted} />
        <Text style={[styles.emptyText, { color: C.textMuted }]}>
          {lang === "fr" ? "Aucun événement populaire" : "No popular events yet"}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        ref={listRef}
        data={events}
        keyExtractor={(e) => "hero_" + String(e.id)}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        onScrollBeginDrag={() => { isPausedRef.current = true; stopTimer(); }}
        getItemLayout={(_, i) => ({ length: SCREEN_W, offset: SCREEN_W * i, index: i })}
        decelerationRate="fast"
        snapToInterval={SCREEN_W}
        snapToAlignment="center"
        extraData={activeIdx}
        renderItem={({ item, index }) => (
          "type" in item && item.type === "venue-ad"
            ? <VenueAdSlide
                item={item}
                lang={lang}
                C={C}
                isSelected={index === activeIdx}
                shouldPlay={canPlay}
                onAdEnd={events.length > 1 ? advanceAfterAd : undefined}
              />
            : <HeroSlide item={item} lang={lang} C={C} />
        )}
      />

      {/* Dots */}
      {events.length > 1 && (
        <View style={styles.dotsRow} pointerEvents="none">
          {events.map((_, i) => (
            <Dot key={i} active={i === activeIdx} />
          ))}
        </View>
      )}
    </View>
  );
}

function VenueAdSlide({
  item,
  lang,
  C,
  isSelected,
  shouldPlay,
  onAdEnd,
}: {
  item: CarouselVenueAd;
  lang: string;
  C: ColorPalette;
  isSelected: boolean;
  shouldPlay: boolean;
  onAdEnd?: () => void;
}) {
  if (!isSelected) {
    return (
      <View style={styles.slideOuter}>
        <View style={[styles.card, { backgroundColor: C.card2, justifyContent: "center", alignItems: "center" }]}>
          <Ionicons name="videocam-outline" size={32} color={C.gold} />
          <Text style={[styles.adVenueName, { color: C.text }]} numberOfLines={1}>{item.venueName}</Text>
        </View>
      </View>
    );
  }

  return <ActiveVenueAdSlide item={item} lang={lang} shouldPlay={shouldPlay} onAdEnd={onAdEnd} />;
}

function ActiveVenueAdSlide({
  item,
  lang,
  shouldPlay,
  onAdEnd,
}: {
  item: CarouselVenueAd;
  lang: string;
  shouldPlay: boolean;
  onAdEnd?: () => void;
}) {
  const player = useVideoPlayer(item.videoUrl, (videoPlayer) => {
    videoPlayer.loop = false;
    videoPlayer.muted = false;
    videoPlayer.volume = 1;
  });
  const videoViewRef = useRef<VideoView>(null);
  const fullscreenRef = useRef(false);
  const endedInFullscreenRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(player.playing);
  const [isMuted, setIsMuted] = useState(player.muted);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (shouldPlay) player.play();
    else player.pause();
    return () => {
      // Retain the native view when merely backgrounded; tearing down an iOS
      // fullscreen controller during an AppState transition is unsafe.
      try { player.pause(); } catch { /* the hook may already have released it */ }
    };
  }, [player, shouldPlay]);

  useEventListener(player, "playingChange", ({ isPlaying: playing }) => setIsPlaying(playing));
  useEventListener(player, "mutedChange", ({ muted }) => setIsMuted(muted));
  useEventListener(player, "statusChange", ({ status }) => setHasError(status === "error"));
  useEventListener(player, "playToEnd", () => {
    if (fullscreenRef.current) {
      endedInFullscreenRef.current = true;
      return;
    }
    if (onAdEnd) onAdEnd();
    else player.replay();
  });

  const toggleAudio = () => {
    const nextMuted = !player.muted;
    player.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!player.playing) player.play();
  };

  const discoverVenue = () => safePush(`/venue/api_${item.venueId}`);

  return (
    <View style={styles.slideOuter}>
      <View style={styles.card}>
        <VideoView
          ref={videoViewRef}
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          playsInline
          fullscreenOptions={{ enable: true, orientation: "landscape" }}
          onFullscreenEnter={() => { fullscreenRef.current = true; }}
          onFullscreenExit={() => {
            fullscreenRef.current = false;
            if (endedInFullscreenRef.current) {
              endedInFullscreenRef.current = false;
              // Give the native fullscreen dismissal its own render cycle.
              // Leave advancement to the next playback end, not its teardown.
              if (shouldPlay) player.replay();
            }
          }}
        />
        <LinearGradient
          colors={["rgba(8,6,22,0.3)", "transparent", "rgba(8,6,22,0.78)"]}
          locations={[0, 0.4, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.adBadge}>
          <Text style={styles.adBadgeText}>{lang === "fr" ? "SPONSORISÉ" : "SPONSORED"}</Text>
        </View>
        <View style={styles.adControls}>
          <TouchableOpacity
            style={styles.adControl}
            onPress={toggleAudio}
            accessibilityRole="button"
            accessibilityLabel={isMuted ? (lang === "fr" ? "Activer le son" : "Turn sound on") : (lang === "fr" ? "Couper le son" : "Mute video")}
            testID="venue-ad-audio-control"
          >
            <Ionicons name={isMuted ? "volume-mute" : "volume-high"} size={18} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.adControl}
            onPress={() => { void videoViewRef.current?.enterFullscreen().catch(() => {}); }}
            accessibilityRole="button"
            accessibilityLabel={lang === "fr" ? "Agrandir la vidéo" : "Expand video"}
            testID="venue-ad-fullscreen-control"
          >
            <Ionicons name="expand-outline" size={17} color="#fff" />
          </TouchableOpacity>
        </View>
        {!isPlaying && !hasError ? (
          <TouchableOpacity
            style={styles.adPlayButton}
            onPress={() => player.play()}
            accessibilityRole="button"
            accessibilityLabel={lang === "fr" ? "Lire la vidéo" : "Play video"}
            testID="venue-ad-play-control"
          >
            <Ionicons name="play" size={24} color="#fff" />
          </TouchableOpacity>
        ) : null}
        {hasError ? (
          <View style={styles.adError} pointerEvents="none">
            <Text style={styles.adErrorText}>{lang === "fr" ? "Vidéo indisponible" : "Video unavailable"}</Text>
          </View>
        ) : null}
        <View style={styles.adContent}>
          <View style={styles.adTextBlock}>
            <Text style={styles.adVenueName} numberOfLines={1}>{item.venueName}</Text>
            {item.venueCity ? <Text style={styles.adVenueCity} numberOfLines={1}>{item.venueCity}</Text> : null}
          </View>
          <TouchableOpacity
            style={styles.adDiscover}
            onPress={discoverVenue}
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={lang === "fr" ? `Découvrir ${item.venueName}` : `Discover ${item.venueName}`}
            testID="venue-ad-discover"
          >
            <Text style={styles.adDiscoverText}>{lang === "fr" ? "Découvrir" : "Discover"}</Text>
            <Ionicons name="arrow-forward" size={15} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function HeroSlide({ item, lang, C }: { item: CarouselEvent; lang: string; C: ColorPalette }) {
  const title = (lang === "fr" ? item.titleFr || item.title : item.title || item.titleFr) ?? "";
  const dateStr = item.date ? formatDateLocalized(item.date, (lang === "fr" ? "fr" : "en"), { short: true }) : "";
  const location = [item.venue, item.city].filter(Boolean).join(" · ");

  return (
    <Pressable
      style={styles.slideOuter}
      onPress={() => safePush(`/event/${item.id}`)}
      android_ripple={{ color: "rgba(255,255,255,0.08)", borderless: false }}
    >
      <View style={styles.card}>
        {/* Image résiliente — retry automatique, skeleton, fallback */}
        <ResilientImage
          uri={item.imageUrl}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          placeholderKind="event"
          fallbackIconSize={48}
          noSkeleton
          debugContext="HeroCarousel"
        />

        {/* Gradient overlay — gentle, bottom-heavy */}
        <LinearGradient
          colors={["transparent", "rgba(8,6,22,0.55)", "rgba(8,6,22,0.88)"]}
          locations={[0.25, 0.6, 1]}
          style={StyleSheet.absoluteFill}
        />

        {/* Category badge — top left */}
        {item.category ? (
          <View style={styles.categoryBadge}>
            <Text style={styles.categoryText}>{item.category.toUpperCase()}</Text>
          </View>
        ) : null}

        {/* Content — bottom */}
        <View style={styles.content}>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>

          <View style={styles.metaRow}>
            {dateStr ? (
              <View style={styles.metaItem}>
                <Ionicons name="calendar-outline" size={12} color="rgba(255,255,255,0.75)" />
                <Text style={styles.metaText}>{dateStr}</Text>
              </View>
            ) : null}
            {location ? (
              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={12} color="rgba(255,255,255,0.75)" />
                <Text style={styles.metaText} numberOfLines={1}>{location}</Text>
              </View>
            ) : null}
          </View>

          {/* CTA */}
          <TouchableOpacity
            style={styles.cta}
            onPress={() => safePush(`/event/${item.id}`)}
            hitSlop={8}
            activeOpacity={0.8}
          >
            <Text style={styles.ctaText}>{lang === "fr" ? "Voir l'événement" : "View event"}</Text>
            <Ionicons name="arrow-forward" size={12} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { position: "relative" },

  slideOuter: {
    width: SCREEN_W,
    paddingHorizontal: CARD_MARGIN,
  },

  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: BORDER_RADIUS,
    overflow: "hidden",
    backgroundColor: "#1F2447",
  },
  adBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    borderRadius: 18,
    backgroundColor: "rgba(8,6,22,0.82)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  adBadgeText: {
    ...caption,
    color: "#fff",
    fontWeight: "700",
    letterSpacing: LetterSpacing.wide,
  },
  adControls: {
    position: "absolute",
    top: 12,
    right: 12,
    flexDirection: "row",
    gap: 8,
  },
  adControl: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(8,6,22,0.74)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  adPlayButton: {
    position: "absolute",
    top: "50%",
    left: "50%",
    width: 56,
    height: 56,
    marginLeft: -28,
    marginTop: -28,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(8,6,22,0.72)",
  },
  adError: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  adErrorText: {
    ...bodySmall,
    color: "#fff",
    backgroundColor: "rgba(8,6,22,0.78)",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  adContent: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
    padding: 16,
  },
  adTextBlock: { flex: 1, gap: 4 },
  adVenueName: {
    ...headingMedium,
    color: "#fff",
    letterSpacing: LetterSpacing.tight,
  },
  adVenueCity: { ...bodySmall, color: "rgba(255,255,255,0.8)" },
  adDiscover: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.18)",
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  adDiscoverText: { ...bodySmall, fontFamily: Fonts.semiBold, color: "#fff" },

  /* Category badge */
  categoryBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    backgroundColor: "rgba(181,168,240,0.25)",
    borderWidth: 1,
    borderColor: "rgba(181,168,240,0.5)",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  categoryText: {
    ...caption,
    color: "#fff",
    letterSpacing: LetterSpacing.widest,
  },

  /* Bottom content */
  content: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: 18,
    gap: 8,
  },
  title: {
    ...headingMedium,
    color: "#fff",
    letterSpacing: LetterSpacing.tight,
  },
  metaRow: { flexDirection: "row", gap: 14, flexWrap: "wrap" },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: {
    ...bodySmall,
    color: "rgba(255,255,255,0.78)",
  },

  /* CTA button */
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 7,
    marginTop: 2,
  },
  ctaText: {
    fontFamily: Fonts.semiBold,
    fontSize: FontSize.sm,
    color: "#fff",
    letterSpacing: LetterSpacing.wide,
  },

  /* Pagination dots */
  dotsRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 5,
    marginTop: 12,
    marginBottom: 2,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },

  /* Empty state */
  emptyWrap: {
    marginHorizontal: CARD_MARGIN,
    height: CARD_HEIGHT,
    borderRadius: BORDER_RADIUS,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  emptyText: {
    fontFamily: Fonts.medium,
    fontSize: FontSize.base,
  },
});
