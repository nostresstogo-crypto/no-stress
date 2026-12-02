import {
  setAuthRefreshHandler,
  setAuthTokenGetter,
  setBaseUrl,
  setOnUnauthorized,
} from "@workspace/api-client-react";
import { resolveAdVideoUploadUrl } from "./videoAdUpload";

const API_BASE = import.meta.env.VITE_API_BASE ||
  (import.meta.env.PROD
    ? "https://api.no-stress.net/api"
    : `${import.meta.env.BASE_URL.replace(/\/$/, "").replace("/nostress-admin", "")}/api`);

const TOKEN_KEY = "admin_token";
const REFRESH_KEY = "admin_refresh_token";

export function setAdminSession(token: string | null, refreshToken: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  else localStorage.removeItem(REFRESH_KEY);
}

export function getAdminToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getAdminRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

let refreshInflight: Promise<string | null> | null = null;
let _logoutCallback: (() => void) | null = null;

export function setLogoutCallback(fn: (() => void) | null): void {
  _logoutCallback = fn;
}

setBaseUrl(API_BASE.replace(/\/api\/?$/, ""));
setAuthTokenGetter(() => getAdminToken());
setAuthRefreshHandler(refreshAccessToken);
setOnUnauthorized(() => _logoutCallback?.());

export function getAdminAssetUrl(objectPath: string): string {
  return `${API_BASE}/storage${objectPath}`;
}

export function getAdminVideoUploadUrl(signedUrl: string): string {
  return resolveAdVideoUploadUrl(signedUrl, {
    apiBase: API_BASE,
    pageUrl: window.location.href,
    // Only the root-hosted VPS admin has this documented nginx proxy.
    useSameOriginProxy: import.meta.env.PROD && import.meta.env.BASE_URL === "/",
  });
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshInflight) return refreshInflight;
  const rt = getAdminRefreshToken();
  if (!rt) return null;
  refreshInflight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (!res.ok) {
        setAdminSession(null, null);
        return null;
      }
      const data = await res.json();
      setAdminSession(data.token, data.refreshToken);
      return data.token as string;
    } catch {
      return null;
    } finally {
      refreshInflight = null;
    }
  })();
  return refreshInflight;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const buildHeaders = (token: string | null): HeadersInit => ({
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options?.headers,
  });

  let res = await fetch(`${API_BASE}${path}`, { ...options, headers: buildHeaders(getAdminToken()) });

  if (res.status === 401) {
    if (!getAdminRefreshToken()) {
      _logoutCallback?.();
      const error = await res.json().catch(() => ({ error: "Erreur réseau" }));
      throw new Error(error.error || `HTTP ${res.status}`);
    }
    const newToken = await refreshAccessToken();
    if (newToken) {
      res = await fetch(`${API_BASE}${path}`, { ...options, headers: buildHeaders(newToken) });
      if (res.status === 401) {
        _logoutCallback?.();
      }
    }
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: "Erreur réseau" }));
    throw new Error(error.error || `HTTP ${res.status}`);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  admin: {
    login: (email: string, password: string) =>
      request<{ token: string; refreshToken: string; admin: { id: string; name: string; firstName?: string | null; email: string; role: string } }>("/admin/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      }),
    logout: () => {
      const refreshToken = getAdminRefreshToken();
      return request("/admin/logout", {
        method: "POST",
        body: JSON.stringify({ refreshToken }),
      });
    },
    me: () => request<{ admin: { adminId: string; name: string; firstName?: string | null; email: string; role: string } }>("/admin/me"),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ message: string }>("/admin/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
    stats: () =>
      request<{
        pendingPartners: number;
        approvedPartners: number;
        rejectedPartners: number;
        totalDeletionRequests: number;
        pendingDeletionRequests: number;
        pendingPublications: number;
        totalPublications: number;
        totalUsers: number;
        totalVenues: number;
      }>("/admin/stats"),
  },
  notifications: {
    partnerNotifications: (missedOnly: boolean) =>
      request<{ notifications: Array<{
        id: number;
        partnerId: number;
        partnerName: string;
        partnerEmail: string;
        type: string;
        titleFr: string;
        bodyFr: string;
        pushSent: number;
        readAt: string | null;
        createdAt: string;
      }> }>(`/admin/partner-notifications?missed=${missedOnly}`),
  },
  partners: {
    list: (status?: string) =>
      request<Partner[]>(`/partners${status ? `?status=${status}` : ""}`),
    get: (id: string) => request<Partner>(`/partners/${id}`),
    approve: (id: string) =>
      request<{ message: string; partner: Partner; emailError?: boolean }>(`/admin/partners/${id}/approve`, { method: "POST" }),
    resendCredentials: (id: string) =>
      request<{ message: string }>(`/admin/partners/${id}/resend-credentials`, { method: "POST" }),
    reject: (id: string, reason: string) =>
      request<{ message: string; partner: Partner }>(`/admin/partners/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
    delete: (id: string, reason: string) =>
      request<{ message: string; deleted: Partner }>(`/admin/partners/${id}`, {
        method: "DELETE",
        body: JSON.stringify({ reason }),
      }),
    extendSubscription: (id: string, months: 1 | 2 | 3 | 6) =>
      request<{ message: string; partner: Partner }>(`/admin/partners/${id}/extend-subscription`, {
        method: "POST",
        body: JSON.stringify({ months }),
      }),
    setSubscription: (id: string, subscriptionUntil: string, subscriptionStart?: string) =>
      request<{ message: string; partner: Partner }>(`/admin/partners/${id}/subscription`, {
        method: "PATCH",
        body: JSON.stringify({ subscriptionUntil, ...(subscriptionStart ? { subscriptionStart } : {}) }),
      }),
    suspend: (id: string, reason: string, until?: string) =>
      request<{ partner: AdminPartner }>(`/admin/partners/${id}/suspend`, {
        method: "PUT",
        body: JSON.stringify({ reason, until }),
      }),
    ban: (id: string, reason: string) =>
      request<{ partner: AdminPartner }>(`/admin/partners/${id}/ban`, {
        method: "PUT",
        body: JSON.stringify({ reason }),
      }),
    reactivate: (id: string) =>
      request<{ partner: AdminPartner }>(`/admin/partners/${id}/reactivate`, {
        method: "PUT",
      }),
    listAccounts: (params: Record<string, string>) => {
      const qs = new URLSearchParams(params).toString();
      return request<{ partners: AdminPartner[]; total: number; page: number; limit: number }>(
        `/admin/partner-accounts${qs ? `?${qs}` : ""}`,
      );
    },
  },
  publications: {
    list: () => request<PartnerEvent[]>("/admin/events"),
    approve: (id: string) =>
      request<PartnerEvent>(`/admin/events/${id}/approve`, { method: "POST" }),
    reject: (id: string) =>
      request<PartnerEvent>(`/admin/events/${id}/reject`, { method: "POST" }),
    delete: (id: string, reason?: string) =>
      request<{ message: string; notification: string; deleted: PartnerEvent }>(`/admin/events/${id}`, {
        method: "DELETE",
        body: JSON.stringify({ reason }),
      }),
  },
  registrations: {
    stats: (period: "day" | "week" | "month" | "year") =>
      request<RegistrationStats>(`/admin/registrations/stats?period=${period}`),
  },
  venues: {
    list: (status?: string) =>
      request<{ venues: Venue[]; total: number }>(`/admin/venues${status ? `?status=${status}` : ""}`),
    listByPartner: (partnerId: string) =>
      request<{ venues: Venue[]; total: number }>(`/admin/venues?partnerId=${partnerId}`),
    approve: (id: string) => request<Venue>(`/admin/venues/${id}/approve`, { method: "POST" }),
    reject: (id: string, reason: string) =>
      request<Venue>(`/admin/venues/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }) }),
  },
  deletionRequests: {
    list: (status?: string) =>
      request<DeletionRequest[]>(`/admin/deletion-requests${status ? `?status=${status}` : ""}`),
    process: (id: string) =>
      request<{ message: string }>(`/admin/deletion-requests/${id}/process`, { method: "POST" }),
    deleteAccount: (id: string) =>
      request<{ message: string; deleted: { kind: "user" | "partner"; id: string } }>(
        `/admin/deletion-requests/${id}/delete-account`,
        { method: "POST" },
      ),
  },
  managers: {
    list: () => request<{ managers: Manager[] }>("/admin/managers"),
    create: (data: { name: string; firstName: string; email: string }) =>
      request<{ manager: Manager }>("/admin/managers", { method: "POST", body: JSON.stringify(data) }),
    resetPassword: (id: string) =>
      request<{ message: string }>(`/admin/managers/${id}/reset-password`, { method: "POST" }),
    delete: (id: string) =>
      request<{ message: string }>(`/admin/managers/${id}`, { method: "DELETE" }),
  },
  users: {
    list: (params?: Record<string, string>) =>
      request<{ users: AdminUser[]; total: number; page: number; limit: number }>(
        `/admin/users${params && Object.keys(params).length ? "?" + new URLSearchParams(params).toString() : ""}`,
      ),
    suspend: (id: string, reason: string, until?: string) =>
      request<{ user: AdminUser }>(`/admin/users/${id}/suspend`, {
        method: "PUT",
        body: JSON.stringify({ reason, until: until || undefined }),
      }),
    ban: (id: string, reason: string) =>
      request<{ user: AdminUser }>(`/admin/users/${id}/ban`, {
        method: "PUT",
        body: JSON.stringify({ reason }),
      }),
    reactivate: (id: string) =>
      request<{ user: AdminUser }>(`/admin/users/${id}/reactivate`, { method: "PUT" }),
  },
  reviews: {
    list: (params?: Record<string, string>) =>
      request<{ reviews: AdminReview[]; total: number; page: number; limit: number }>(
        `/admin/reviews${params && Object.keys(params).length ? "?" + new URLSearchParams(params).toString() : ""}`,
      ),
    approve: (id: string) =>
      request<{ review: AdminReview }>(`/admin/reviews/${id}/approve`, { method: "PUT" }),
    reject: (id: string) =>
      request<{ review: AdminReview }>(`/admin/reviews/${id}/reject`, { method: "PUT" }),
    delete: (id: string) =>
      request<{ message: string; deleted: AdminReview }>(`/admin/reviews/${id}`, { method: "DELETE" }),
  },
  config: {
    // Countries
    listCountries: () => request<{ countries: ConfigCountry[] }>("/config/countries"),
    createCountry: (data: { code: string; name: string; emoji: string }) =>
      request<{ country: ConfigCountry }>("/admin/config/countries", { method: "POST", body: JSON.stringify(data) }),
    updateCountry: (id: number, data: Partial<{ code: string; name: string; emoji: string }>) =>
      request<{ country: ConfigCountry }>(`/admin/config/countries/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteCountry: (id: number) =>
      request<{ deleted: ConfigCountry }>(`/admin/config/countries/${id}`, { method: "DELETE" }),
    // Cities
    listCities: (countryId?: number) =>
      request<{ cities: ConfigCity[] }>(`/config/cities${countryId ? `?countryId=${countryId}` : ""}`),
    createCity: (data: { slug: string; name: string; countryId: number; emoji: string; latitude?: number; longitude?: number }) =>
      request<{ city: ConfigCity }>("/admin/config/cities", { method: "POST", body: JSON.stringify(data) }),
    updateCity: (id: number, data: Partial<{ slug: string; name: string; countryId: number; emoji: string; latitude: number; longitude: number }>) =>
      request<{ city: ConfigCity }>(`/admin/config/cities/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteCity: (id: number) =>
      request<{ deleted: ConfigCity }>(`/admin/config/cities/${id}`, { method: "DELETE" }),
    // Event categories
    listEventCategories: () => request<{ eventCategories: ConfigEventCategory[] }>("/config/event-categories"),
    createEventCategory: (data: { key: string; labelFr: string; labelEn: string; icon: string; color: string; sortOrder?: number }) =>
      request<{ eventCategory: ConfigEventCategory }>("/admin/config/event-categories", { method: "POST", body: JSON.stringify(data) }),
    updateEventCategory: (id: number, data: Partial<{ key: string; labelFr: string; labelEn: string; icon: string; color: string; sortOrder: number }>) =>
      request<{ eventCategory: ConfigEventCategory }>(`/admin/config/event-categories/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteEventCategory: (id: number) =>
      request<{ deleted: ConfigEventCategory }>(`/admin/config/event-categories/${id}`, { method: "DELETE" }),
    // Venue types
    listVenueTypes: () => request<{ venueTypes: ConfigVenueType[] }>("/config/venue-types"),
    createVenueType: (data: { key: string; labelFr: string; labelEn: string; icon: string; sortOrder?: number }) =>
      request<{ venueType: ConfigVenueType }>("/admin/config/venue-types", { method: "POST", body: JSON.stringify(data) }),
    updateVenueType: (id: number, data: Partial<{ key: string; labelFr: string; labelEn: string; icon: string; sortOrder: number }>) =>
      request<{ venueType: ConfigVenueType }>(`/admin/config/venue-types/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteVenueType: (id: number) =>
      request<{ deleted: ConfigVenueType }>(`/admin/config/venue-types/${id}`, { method: "DELETE" }),
  },
};

export interface Manager {
  id: string;
  name: string;
  firstName: string | null;
  email: string;
  createdAt: string;
}

export interface Partner {
  id: string;
  email: string;
  contactName: string;
  businessName: string;
  businessType: string;
  phone: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  description: string | null;
  websiteUrl: string | null;
  status: "pending" | "approved" | "rejected" | "archived" | "suspended" | "banned";
  rejectionReason: string | null;
  statusReason: string | null;
  statusUntil: string | null;
  subscriptionUntil?: string | null;
  subscription?: { active: boolean; subscriptionUntil: string | null; subscriptionStart: string | null; daysRemaining: number };
  subscriptionWarningEmailSentAt?: string | null;
  subscriptionWarningPushSentAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPartner {
  id: string;
  email: string;
  contactName: string;
  businessName: string;
  businessType: string;
  city: string;
  phone: string;
  status: string;
  statusReason: string | null;
  statusUntil: string | null;
  createdAt: string;
}

export interface PartnerEvent {
  id: string;
  partnerId: string;
  partnerName: string;
  title: string;
  description: string;
  date: string;
  time: string;
  city: string;
  category: string;
  priceFCFA: number;
  isFree: boolean;
  status: "pending" | "approved" | "rejected" | "archived";
  isArchived?: boolean;
  createdAt: string;
}

export interface Venue {
  id: string;
  partnerId: string | null;
  partnerName: string | null;
  partnerEmail: string | null;
  name: string;
  type: string | null;
  city: string | null;
  address: string | null;
  description: string | null;
  phone: string | null;
  websiteUrl: string | null;
  imageUrl: string | null;
  images: string[];
  latitude: number | null;
  longitude: number | null;
  status: "pending" | "approved" | "rejected";
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeletionRequest {
  id: string;
  email: string;
  name: string;
  accountType: string;
  reason: string | null;
  status: "pending" | "processed";
  userId: string | null;
  partnerId: string | null;
  createdAt: string;
}

export interface RegistrationStats {
  partnerCount: number;
  clientCount: number;
  total: number;
  buckets: { label: string; partners: number; clients: number }[];
}

export interface ConfigCountry {
  id: number;
  code: string;
  name: string;
  emoji: string;
  createdAt: string;
}

export interface ConfigCity {
  id: number;
  slug: string;
  name: string;
  emoji: string;
  latitude: number | null;
  longitude: number | null;
  countryId: number;
  countryName?: string;
  countryCode?: string;
  createdAt?: string;
}

export interface ConfigEventCategory {
  id: number;
  key: string;
  labelFr: string;
  labelEn: string;
  icon: string;
  color: string;
  sortOrder: number;
  createdAt: string;
}

export interface ConfigVenueType {
  id: number;
  key: string;
  labelFr: string;
  labelEn: string;
  icon: string;
  sortOrder: number;
  createdAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string | null;
  firstName: string | null;
  phone: string | null;
  country: string | null;
  status: "active" | "suspended" | "banned";
  statusReason: string | null;
  statusUntil: string | null;
  role: string;
  createdAt: string;
}

export interface AdminReview {
  id: string;
  userId: string | null;
  partnerId: string | null;
  itemType: string;
  itemId: string;
  rating: number;
  comment: string | null;
  status: "pending" | "approved" | "rejected";
  adminId: number | null;
  createdAt: string;
  authorName: string | null;
  authorEmail: string | null;
  authorPhone: string | null;
  authorStatus: string | null;
  authorCreatedAt: string | null;
  authorBusinessName: string | null;
  itemTitle: string | null;
  itemCity: string | null;
  itemDate: string | null;
  itemStatus: string | null;
  itemPartnerId: number | null;
  itemImageUrl: string | null;
  itemVenueType: string | null;
}
