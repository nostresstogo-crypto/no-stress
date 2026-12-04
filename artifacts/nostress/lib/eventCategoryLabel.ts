interface CategoryLabel {
  key: string;
  labelFr?: string | null;
  labelEn?: string | null;
}

/** Admin labels are authoritative; untranslated app languages use French. */
export function eventCategoryLabel(
  categories: readonly CategoryLabel[],
  key: string,
  lang: string,
): string {
  const category = categories.find((item) => item.key === key);
  const preferred = lang === "en" ? category?.labelEn : category?.labelFr;
  const alternate = lang === "en" ? category?.labelFr : category?.labelEn;
  return preferred?.trim() || alternate?.trim() || key;
}
