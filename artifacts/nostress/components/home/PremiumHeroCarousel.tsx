/**
 * Video-only home carousel with the original full-bleed ad presentation.
 * The native player controls are enabled when the video enters fullscreen.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated, AppState, FlatList, NativeScrollEvent, NativeSyntheticEvent,
  StyleSheet, Text, TouchableOpacity, useWindowDimensions, View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useEventListener } from "expo";
import { VideoView, useVideoPlayer } from "expo-video";
import { useColors } from "@/context/AppContext";
import { Fonts } from "@/constants/typography";
import { safePush } from "@/lib/navigation";

const GAP = 12;
const CARD_MARGIN = 16;
const CARD_HEIGHT = 290;

export interface CarouselVenueAd {
  id: string;
  type: "venue-ad";
  venueId: string;
  venueName: string;
  venueCity?: string | null;
  videoUrl: string;
}

export type CarouselItem = CarouselVenueAd;

interface Props {
  events: CarouselVenueAd[];
  lang: string;
  isVisible?: boolean;
}

export function PremiumHeroCarousel({ events, lang, isVisible = true }: Props) {
  const C = useColors();
  const { width } = useWindowDimensions();
  // Keep a clear glimpse of the neighboring slide without shrinking the video
  // enough to lose the original, edge-to-edge card presentation.
  const cardWidth = Math.min(width - CARD_MARGIN * 2 - 16, 620);
  const stride = cardWidth + GAP;
  const gutter = (width - cardWidth) / 2;
  const [activeIdx, setActiveIdx] = useState(0);
  const [appState, setAppState] = useState(AppState.currentState);
  const [isFocused, setIsFocused] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const listRef = useRef<FlatList<CarouselVenueAd>>(null);
  const dragging = useRef(false);
  const scrollX = useRef(new Animated.Value(0)).current;
  const activeId = useRef<string | undefined>(undefined);
  const selectedIndex = Math.min(activeIdx, Math.max(0, events.length - 1));
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;
  activeId.current = events[selectedIndex]?.id;
  const canPlay = appState === "active" && isFocused && (isVisible || fullscreen);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", setAppState);
    return () => subscription.remove();
  }, []);

  useFocusEffect(useCallback(() => {
    setIsFocused(true);
    return () => setIsFocused(false);
  }, []));

  useEffect(() => {
    // Keep position valid after an ad is removed/refetched or the device rotates.
    const next = selectedIndexRef.current;
    setActiveIdx(next);
    scrollX.setValue(next * stride);
    listRef.current?.scrollToOffset({ offset: next * stride, animated: false });
  }, [events.length, stride, scrollX]);

  const goTo = useCallback((index: number) => {
    if (fullscreen || index < 0 || index >= events.length) return;
    dragging.current = false;
    setActiveIdx(index);
    listRef.current?.scrollToOffset({ offset: index * stride, animated: true });
  }, [events.length, fullscreen, stride]);

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.max(0, Math.min(Math.round(e.nativeEvent.contentOffset.x / stride), events.length - 1));
    dragging.current = false;
    setActiveIdx(index);
  };

  if (!events.length) return null;

  return (
    <View testID="home-video-carousel">
      <Animated.FlatList
        ref={listRef}
        data={events}
        horizontal
        scrollEnabled={!fullscreen && events.length > 1}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: gutter }}
        ItemSeparatorComponent={() => <View style={{ width: GAP }} />}
        showsHorizontalScrollIndicator={false}
        snapToInterval={stride}
        decelerationRate="fast"
        disableIntervalMomentum
        removeClippedSubviews={false}
        initialNumToRender={3}
        windowSize={3}
        getItemLayout={(_, index) => ({ length: stride, offset: stride * index, index })}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: true },
        )}
        scrollEventThrottle={16}
        onScrollBeginDrag={() => { dragging.current = true; }}
        onScrollEndDrag={(event) => {
          // A slow drag may not produce a momentum-end event (notably on web).
          if (Math.abs(event.nativeEvent.velocity?.x ?? 0) < 0.05) settle(event);
        }}
        onMomentumScrollEnd={settle}
        extraData={`${selectedIndex}-${canPlay}`}
        renderItem={({ item, index }) => (
          <Animated.View style={{
            width: cardWidth,
            paddingVertical: 10,
            transform: [
              { scale: scrollX.interpolate({
                inputRange: [(index - 1) * stride, index * stride, (index + 1) * stride],
                outputRange: [0.92, 1, 0.92], extrapolate: "clamp",
              }) },
              { translateY: scrollX.interpolate({
                inputRange: [(index - 1) * stride, index * stride, (index + 1) * stride],
                outputRange: [10, 0, 10], extrapolate: "clamp",
              }) },
            ],
          }}>
            {index === selectedIndex ? (
              <ActiveVenueAdSlide
                key={item.id}
                item={item}
                lang={lang}
                shouldPlay={canPlay}
                onFullscreenChange={setFullscreen}
                onAdEnd={events.length > 1 ? () => {
                  if (!dragging.current && canPlay && activeId.current === item.id) {
                    goTo((index + 1) % events.length);
                  }
                } : undefined}
              />
            ) : (
              <View style={[styles.preview, { backgroundColor: C.card2, borderColor: C.border }]}>
                <Ionicons name="play-circle-outline" size={44} color={C.lavender} />
                <Text style={[styles.venueName, { color: C.text }]} numberOfLines={2}>{item.venueName}</Text>
                <Text style={[styles.caption, { color: C.textMuted }]}>
                  {lang === "fr" ? "Publicité vidéo" : "Video advertisement"}
                </Text>
              </View>
            )}
          </Animated.View>
        )}
      />
      {events.length > 1 && (
        <View style={styles.pagination}>
          <TouchableOpacity
            onPress={() => goTo(selectedIndex - 1)}
            disabled={selectedIndex === 0 || fullscreen}
            accessibilityRole="button"
            accessibilityLabel={lang === "fr" ? "Vidéo précédente" : "Previous video"}
            testID="venue-ad-previous"
            style={[styles.navButton, { opacity: selectedIndex === 0 || fullscreen ? 0.3 : 1 }]}
          >
            <Ionicons name="chevron-back" size={23} color={C.text} />
          </TouchableOpacity>
          <Text style={[styles.caption, { color: C.textMuted }]} accessibilityLiveRegion="polite">
            {lang === "fr" ? "Vidéo" : "Video"} {selectedIndex + 1} / {events.length}
          </Text>
          <TouchableOpacity
            onPress={() => goTo(selectedIndex + 1)}
            disabled={selectedIndex === events.length - 1 || fullscreen}
            accessibilityRole="button"
            accessibilityLabel={lang === "fr" ? "Vidéo suivante" : "Next video"}
            testID="venue-ad-next"
            style={[styles.navButton, { opacity: selectedIndex === events.length - 1 || fullscreen ? 0.3 : 1 }]}
          >
            <Ionicons name="chevron-forward" size={23} color={C.text} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function ActiveVenueAdSlide({ item, lang, shouldPlay, onAdEnd, onFullscreenChange }: {
  item: CarouselVenueAd;
  lang: string;
  shouldPlay: boolean;
  onAdEnd?: () => void;
  onFullscreenChange: (value: boolean) => void;
}) {
  const C = useColors();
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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);

  useEffect(() => {
    if (shouldPlay) player.play();
    else player.pause();
    return () => {
      try { player.pause(); } catch { /* The hook can already have released it. */ }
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
    player.muted = !player.muted;
    if (!player.playing) player.play();
  };

  const enterFullscreen = async () => {
    setFullscreenError(false);
    try {
      await videoViewRef.current?.enterFullscreen();
    } catch {
      setFullscreenError(true);
    }
  };

  return (
    <View style={styles.slideOuter}>
      <View style={[styles.card, { backgroundColor: C.card2, borderColor: C.border }]}>
        <VideoView
          ref={videoViewRef}
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          // Preserve the original clean inline ad look. Native transport and
          // exit-fullscreen controls are switched on while fullscreen is open.
          nativeControls={isFullscreen}
          showsTimecodes
          requiresLinearPlayback={false}
          playsInline
          fullscreenOptions={{ enable: true, orientation: "landscape" }}
          onFullscreenEnter={() => {
            fullscreenRef.current = true;
            setIsFullscreen(true);
            onFullscreenChange(true);
          }}
          onFullscreenExit={() => {
            fullscreenRef.current = false;
            setIsFullscreen(false);
            onFullscreenChange(false);
            if (endedInFullscreenRef.current) {
              endedInFullscreenRef.current = false;
              if (shouldPlay) player.replay();
            }
          }}
          testID="venue-ad-video"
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
            onPress={enterFullscreen}
            accessibilityRole="button"
            accessibilityLabel={lang === "fr" ? "Agrandir la vidéo" : "Expand video"}
            accessibilityHint={lang === "fr" ? "Ouvre le lecteur vidéo avec ses commandes natives" : "Opens the video player with native controls"}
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
        {hasError && (
          <View style={styles.error} pointerEvents="none">
            <Text style={styles.adErrorText}>{lang === "fr" ? "Vidéo indisponible" : "Video unavailable"}</Text>
          </View>
        )}
        <View style={styles.adContent}>
          <View style={styles.adTextBlock}>
            <Text style={styles.adVenueName} numberOfLines={1}>{item.venueName}</Text>
            {item.venueCity ? <Text style={styles.adVenueCity} numberOfLines={1}>{item.venueCity}</Text> : null}
          </View>
          <TouchableOpacity
            style={styles.adDiscover}
            onPress={() => safePush(`/venue/api_${item.venueId}`)}
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={lang === "fr" ? `Découvrir ${item.venueName}` : `Discover ${item.venueName}`}
            testID="venue-ad-discover"
          >
            <Text style={styles.adDiscoverText}>{lang === "fr" ? "Découvrir" : "Discover"}</Text>
            <Ionicons name="arrow-forward" size={15} color="#fff" />
          </TouchableOpacity>
        </View>
        {fullscreenError && (
          <View style={styles.fullscreenError} accessibilityRole="alert">
            <Text style={styles.adErrorText}>
              {lang === "fr" ? "Impossible d’ouvrir le plein écran. Réessayez." : "Could not open fullscreen. Try again."}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slideOuter: { width: "100%" },
  card: {
    height: CARD_HEIGHT,
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1,
    backgroundColor: "#1F2447",
  },
  preview: {
    height: CARD_HEIGHT, borderRadius: 22, borderWidth: 1,
    justifyContent: "center", alignItems: "center", padding: 14, gap: 12,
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
  adBadgeText: { fontFamily: Fonts.bold, fontSize: 10, color: "#fff", letterSpacing: 1.2 },
  adControls: { position: "absolute", top: 12, right: 12, flexDirection: "row", gap: 8 },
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
  adErrorText: {
    fontFamily: Fonts.medium,
    fontSize: 14,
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
  adVenueName: { fontFamily: Fonts.bold, fontSize: 20, lineHeight: 25, color: "#fff" },
  adVenueCity: { fontFamily: Fonts.medium, fontSize: 14, lineHeight: 20, color: "rgba(255,255,255,0.82)" },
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
  adDiscoverText: { fontFamily: Fonts.semiBold, fontSize: 14, color: "#fff" },
  fullscreenError: { position: "absolute", left: 12, right: 12, bottom: 70, alignItems: "center" },
  venueName: { fontFamily: Fonts.bold, fontSize: 18, lineHeight: 24 },
  caption: { fontFamily: Fonts.medium, fontSize: 14, lineHeight: 20 },
  navButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  pagination: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8 },
  error: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
});
