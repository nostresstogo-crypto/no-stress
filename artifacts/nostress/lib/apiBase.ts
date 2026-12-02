import Constants from "expo-constants";

type ExtraConfig = {
  apiBase?: string;
  webBase?: string;
};

const extra = (Constants.expoConfig?.extra ?? {}) as ExtraConfig;

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function resolveBase(
  explicitEnvValue: string | undefined,
  extraKey: keyof ExtraConfig,
  replitSuffix: string,
): string {
  const explicit = explicitEnvValue?.trim();
  if (explicit) return stripTrailingSlash(explicit);
  const fromExtra = extra[extraKey];
  if (fromExtra) return stripTrailingSlash(fromExtra);
  const replitDomain = process.env.EXPO_PUBLIC_DOMAIN;
  if (replitDomain) return `https://${replitDomain}${replitSuffix}`;
  return `http://localhost:8080${replitSuffix}`;
}

// Expo only inlines EXPO_PUBLIC_* variables accessed with literal dot notation.
// Do not replace these with process.env[key]: native bundles have no Node env.
export const API_BASE = resolveBase(process.env.EXPO_PUBLIC_API_BASE, "apiBase", "/api");
export const WEB_BASE = resolveBase(process.env.EXPO_PUBLIC_WEB_BASE, "webBase", "/nostress-web");

if (typeof console !== "undefined") {
  console.log("[apiBase] API_BASE =", API_BASE);
}
