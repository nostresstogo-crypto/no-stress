import React, { useMemo } from "react";
import { StyleSheet, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ColorPalette } from "@/constants/colors";
import { useT, useColors, useApp } from "@/context/AppContext";
import { CATEGORIES } from "@/constants/data";
import { eventCategoryLabel } from "@/lib/eventCategoryLabel";

interface CategoryPillProps {
  categoryKey: string;
  selected?: boolean;
  onPress: () => void;
  label?: string;
}

export function CategoryPill({ categoryKey, selected, onPress, label }: CategoryPillProps) {
  const t = useT();
  const C = useColors();
  const styles = useMemo(() => makeStyles(C), [C]);
  const { configEventCategories, lang } = useApp();
  const cat =
    configEventCategories.find((c) => c.key === categoryKey) ??
    CATEGORIES.find((c) => c.key === categoryKey);
  const color = cat?.color || C.lavender;
  const icon = cat?.icon || "apps";
  const text = label ?? (categoryKey
    ? eventCategoryLabel(configEventCategories, categoryKey, lang)
    : t("allEvents"));
  // Category colors are bright pastels — dark ink reads well on all of them in both themes.
  const onSelectedFg = "#1A1830";

  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={text}
      testID={`event-category-${categoryKey || "all"}`}
      activeOpacity={0.8}
      style={[styles.pill, selected && { backgroundColor: color, borderColor: color }]}
    >
      <Ionicons
        name={icon as any}
        size={14}
        color={selected ? onSelectedFg : color}
      />
      <Text style={[styles.text, selected && { color: onSelectedFg }]}>{text}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (C: ColorPalette) =>
  StyleSheet.create({
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    text: {
      fontSize: 13,
      fontFamily: "Inter_500Medium",
      color: C.text,
    },
  });
