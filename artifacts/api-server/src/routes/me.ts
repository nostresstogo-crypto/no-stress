import { Router, type IRouter } from "express";
import { and, eq, inArray, isNull, desc, sql } from "drizzle-orm";
import {
  db,
  usersTable,
  partnersTable,
  favoritesTable,
  eventsTable,
  venuesTable,
  reviewsTable,
  partnerNotificationsTable,
} from "@workspace/db";
import {
  requireAuth,
  hashPassword,
  verifyPassword,
  revokeAllForSubject,
} from "../lib/auth-utils.js";
import { notifyPasswordChanged } from "../lib/pushNotifications.js";

const router: IRouter = Router();

function userIdFromAuth(auth: any): number | null {
  const sub: string = auth?.sub || "";
  if (!sub.startsWith("u_")) return null;
  const id = parseInt(sub.slice(2), 10);
  return Number.isFinite(id) ? id : null;
}

function partnerIdFromAuth(auth: any): number | null {
  const sub: string = auth?.sub || "";
  if (!sub.startsWith("p_")) return null;
  const id = parseInt(sub.slice(2), 10);
  return Number.isFinite(id) ? id : null;
}

function publicUser(u: typeof usersTable.$inferSelect) {
  return {
    id: String(u.id),
    email: u.email,
    name: u.name,
    firstName: u.firstName ?? null,
    lastName: u.lastName ?? null,
    gender: u.gender ?? null,
    phone: u.phone,
    country: u.country,
    role: u.role,
    profileImage: u.profileImage ?? null,
    emailVerified: !!u.emailVerified,
  };
}

function publicPartner(p: typeof partnersTable.$inferSelect) {
  return {
    id: String(p.id),
    email: p.email,
    contactName: p.contactName,
    businessName: p.businessName,
    businessType: p.businessType,
    phone: p.phone,
    city: p.city,
    country: p.country ?? null,
    description: p.description ?? null,
    websiteUrl: p.websiteUrl ?? null,
    latitude: p.latitude,
    longitude: p.longitude,
    status: p.status,
    rejectionReason: p.rejectionReason ?? null,
    profileImage: p.profileImage ?? null,
    emailVerified: !!p.emailVerified,
    displayName: p.displayName ?? null,
    subscription: (() => {
      const until = p.subscriptionUntil ? new Date(p.subscriptionUntil) : null;
      const start = p.subscriptionStart ? new Date(p.subscriptionStart) : null;
      const active = p.status === "approved" && !!until && until.getTime() > Date.now();
      const daysRemaining = until ? Math.max(0, Math.ceil((until.getTime() - Date.now()) / 86_400_000)) : 0;
      return { active, subscriptionUntil: until ? until.toISOString() : null, subscriptionStart: start ? start.toISOString() : null, daysRemaining };
    })(),
  };
}

// ── User profile ────────────────────────────────────────────────────────────
router.patch("/users/me", requireAuth, async (req: any, res) => {
  const id = userIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux utilisateurs." });
  const allowed: any = {};
  for (const k of ["name", "firstName", "lastName", "gender", "phone", "country", "profileImage"]) {
    if (k in req.body) {
      const v = req.body[k];
      allowed[k] = typeof v === "string" ? v.trim() || null : v;
    }
  }
  if ("gender" in allowed && allowed.gender && !["F", "M", "ND"].includes(String(allowed.gender).toUpperCase())) {
    return res.status(400).json({ error: "Sexe invalide. Valeurs acceptées : F, M, ND." });
  }
  if ("gender" in allowed && allowed.gender) allowed.gender = String(allowed.gender).toUpperCase();
  if (("firstName" in allowed) || ("lastName" in allowed)) {
    const fn = ("firstName" in allowed ? allowed.firstName : undefined) ?? null;
    const ln = ("lastName" in allowed ? allowed.lastName : undefined) ?? null;
    if (fn !== null && (typeof fn !== "string" || fn.length < 1)) {
      return res.status(400).json({ error: "Prénom invalide." });
    }
    if (ln !== null && (typeof ln !== "string" || ln.length < 1)) {
      return res.status(400).json({ error: "Nom invalide." });
    }
    if (fn || ln) {
      allowed.name = `${fn ?? ""} ${ln ?? ""}`.trim() || allowed.name || undefined;
    }
  }
  if ("name" in allowed && allowed.name && (typeof allowed.name !== "string" || allowed.name.length < 2)) {
    return res.status(400).json({ error: "Le nom doit contenir au moins 2 caractères." });
  }
  if (Object.keys(allowed).length === 0) {
    return res.status(400).json({ error: "Aucun champ à mettre à jour." });
  }
  const [updated] = await db
    .update(usersTable)
    .set(allowed)
    .where(eq(usersTable.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: "Compte introuvable." });
  return res.json({ user: publicUser(updated) });
});

router.post("/users/me/change-password", requireAuth, async (req: any, res) => {
  const id = userIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux utilisateurs." });
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return res.status(400).json({ error: "Mot de passe actuel et nouveau requis." });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: "Le nouveau mot de passe doit faire au moins 8 caractères." });
  }
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!user) return res.status(404).json({ error: "Compte introuvable." });
  const ok = await verifyPassword(currentPassword, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "Mot de passe actuel incorrect." });
  const newHash = await hashPassword(newPassword);
  await db.update(usersTable).set({ passwordHash: newHash }).where(eq(usersTable.id, id));
  // Invalidate all other sessions; current refresh token is also revoked, mobile must re-login.
  await revokeAllForSubject(`u_${id}`);
  notifyPasswordChanged({ id, role: "user" }).catch(() => {});
  return res.json({ message: "Mot de passe modifié. Reconnectez-vous." });
});

// ── Partner profile ─────────────────────────────────────────────────────────
router.get("/partners/me", requireAuth, async (req: any, res) => {
  const id = partnerIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux partenaires." });
  const [partner] = await db.select().from(partnersTable).where(eq(partnersTable.id, id));
  if (!partner) return res.status(404).json({ error: "Compte introuvable." });
  return res.json({ partner: publicPartner(partner) });
});

router.patch("/partners/me", requireAuth, async (req: any, res) => {
  const id = partnerIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux partenaires." });
  const allowed: any = {};
  for (const k of ["contactName", "businessName", "businessType", "phone", "city", "country", "description", "websiteUrl", "profileImage", "displayName"]) {
    if (k in req.body) {
      const v = req.body[k];
      allowed[k] = typeof v === "string" ? v.trim() || null : v;
    }
  }
  // latitude / longitude — accept numbers or null (null explicitly clears coordinates)
  if ("latitude" in req.body) {
    const v = req.body.latitude;
    if (v === null || v === "" || v === undefined) {
      allowed.latitude = null;
    } else {
      const n = Number(v);
      if (!Number.isFinite(n) || n < -90 || n > 90) {
        return res.status(400).json({ error: "Latitude invalide." });
      }
      allowed.latitude = n;
    }
  }
  if ("longitude" in req.body) {
    const v = req.body.longitude;
    if (v === null || v === "" || v === undefined) {
      allowed.longitude = null;
    } else {
      const n = Number(v);
      if (!Number.isFinite(n) || n < -180 || n > 180) {
        return res.status(400).json({ error: "Longitude invalide." });
      }
      allowed.longitude = n;
    }
  }
  if ("contactName" in allowed && !allowed.contactName) {
    return res.status(400).json({ error: "Nom du contact requis." });
  }
  if ("businessName" in allowed && !allowed.businessName) {
    return res.status(400).json({ error: "Nom de la structure requis." });
  }
  if (Object.keys(allowed).length === 0) {
    return res.status(400).json({ error: "Aucun champ à mettre à jour." });
  }
  allowed.updatedAt = new Date();
  const [updated] = await db
    .update(partnersTable)
    .set(allowed)
    .where(eq(partnersTable.id, id))
    .returning();
  if (!updated) return res.status(404).json({ error: "Compte introuvable." });
  return res.json({ partner: publicPartner(updated) });
});

router.post("/partners/me/change-password", requireAuth, async (req: any, res) => {
  const id = partnerIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux partenaires." });
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return res.status(400).json({ error: "Mot de passe actuel et nouveau requis." });
  }
  if (newPassword.length < 8) {
    return res.status(400).json({ error: "Le nouveau mot de passe doit faire au moins 8 caractères." });
  }
  const [partner] = await db.select().from(partnersTable).where(eq(partnersTable.id, id));
  if (!partner) return res.status(404).json({ error: "Compte introuvable." });
  if (!partner.passwordHash) return res.status(400).json({ error: "Mot de passe non défini." });
  const ok = await verifyPassword(currentPassword, partner.passwordHash);
  if (!ok) return res.status(401).json({ error: "Mot de passe actuel incorrect." });
  const newHash = await hashPassword(newPassword);
  await db
    .update(partnersTable)
    .set({ passwordHash: newHash, updatedAt: new Date() })
    .where(eq(partnersTable.id, id));
  await revokeAllForSubject(`p_${id}`);
  notifyPasswordChanged({ id, role: "partner" }).catch(() => {});
  return res.json({ message: "Mot de passe modifié. Reconnectez-vous." });
});

// ── Favorites (users + partners) ────────────────────────────────────────────
function parseItem(body: any): { itemType: "event" | "venue"; itemId: number } | null {
  const itemType = String(body?.itemType || "");
  const itemId = parseInt(String(body?.itemId), 10);
  if ((itemType !== "event" && itemType !== "venue") || !Number.isFinite(itemId)) {
    return null;
  }
  return { itemType, itemId };
}

router.get("/me/favorites", requireAuth, async (req: any, res) => {
  const id = userIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux utilisateurs." });
  const rows = await db.select().from(favoritesTable).where(eq(favoritesTable.userId, id));
  const events = rows.filter((r) => r.itemType === "event").map((r) => String(r.itemId));
  const venues = rows.filter((r) => r.itemType === "venue").map((r) => String(r.itemId));
  return res.json({ events, venues });
});

router.post("/me/favorites", requireAuth, async (req: any, res) => {
  const id = userIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux utilisateurs." });
  const item = parseItem(req.body);
  if (!item) return res.status(400).json({ error: "Type ou identifiant invalide." });
  if (item.itemType === "event") {
    const [e] = await db.select({ id: eventsTable.id, status: eventsTable.status }).from(eventsTable).where(eq(eventsTable.id, item.itemId));
    if (!e || e.status !== "approved") return res.status(404).json({ error: "Événement introuvable." });
  } else {
    const [v] = await db.select({ id: venuesTable.id, status: venuesTable.status }).from(venuesTable).where(eq(venuesTable.id, item.itemId));
    if (!v || v.status !== "approved") return res.status(404).json({ error: "Lieu introuvable." });
  }
  await db
    .insert(favoritesTable)
    .values({ userId: id, itemType: item.itemType, itemId: item.itemId })
    .onConflictDoNothing();
  return res.json({ ok: true });
});

router.delete("/me/favorites", requireAuth, async (req: any, res) => {
  const id = userIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux utilisateurs." });
  const itemType = String(req.query.itemType || req.body?.itemType || "");
  const itemId = parseInt(String(req.query.itemId ?? req.body?.itemId), 10);
  if ((itemType !== "event" && itemType !== "venue") || !Number.isFinite(itemId)) {
    return res.status(400).json({ error: "Type ou identifiant invalide." });
  }
  await db
    .delete(favoritesTable)
    .where(and(
      eq(favoritesTable.userId, id),
      eq(favoritesTable.itemType, itemType),
      eq(favoritesTable.itemId, itemId),
    ));
  return res.json({ ok: true });
});

// ── Favorites partenaires ────────────────────────────────────────────────────
router.get("/partners/me/favorites", requireAuth, async (req: any, res) => {
  const id = partnerIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux partenaires." });
  const rows = await db.select().from(favoritesTable).where(eq(favoritesTable.partnerId, id));
  const events = rows.filter((r) => r.itemType === "event").map((r) => String(r.itemId));
  const venues = rows.filter((r) => r.itemType === "venue").map((r) => String(r.itemId));
  return res.json({ events, venues });
});

router.post("/partners/me/favorites", requireAuth, async (req: any, res) => {
  const id = partnerIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux partenaires." });
  const item = parseItem(req.body);
  if (!item) return res.status(400).json({ error: "Type ou identifiant invalide." });
  if (item.itemType === "event") {
    const [e] = await db.select({ id: eventsTable.id, status: eventsTable.status, partnerId: eventsTable.partnerId }).from(eventsTable).where(eq(eventsTable.id, item.itemId));
    if (!e || e.status !== "approved") return res.status(404).json({ error: "Événement introuvable." });
    if (e.partnerId === id) return res.status(400).json({ error: "Vous ne pouvez pas mettre en favori votre propre événement." });
  } else {
    const [v] = await db.select({ id: venuesTable.id, status: venuesTable.status, partnerId: venuesTable.partnerId }).from(venuesTable).where(eq(venuesTable.id, item.itemId));
    if (!v || v.status !== "approved") return res.status(404).json({ error: "Lieu introuvable." });
    if (v.partnerId === id) return res.status(400).json({ error: "Vous ne pouvez pas mettre en favori votre propre lieu." });
  }
  await db
    .insert(favoritesTable)
    .values({ partnerId: id, itemType: item.itemType, itemId: item.itemId })
    .onConflictDoNothing();
  return res.json({ ok: true });
});

router.delete("/partners/me/favorites", requireAuth, async (req: any, res) => {
  const id = partnerIdFromAuth(req.auth);
  if (id == null) return res.status(403).json({ error: "Réservé aux partenaires." });
  const itemType = String(req.query.itemType || req.body?.itemType || "");
  const itemId = parseInt(String(req.query.itemId ?? req.body?.itemId), 10);
  if ((itemType !== "event" && itemType !== "venue") || !Number.isFinite(itemId)) {
    return res.status(400).json({ error: "Type ou identifiant invalide." });
  }
  await db
    .delete(favoritesTable)
    .where(and(
      eq(favoritesTable.partnerId, id),
      eq(favoritesTable.itemType, itemType),
      eq(favoritesTable.itemId, itemId),
    ));
  return res.json({ ok: true });
});

// ── Partner stats (real data only) ─────────────────────────────────────────
router.get("/partners/me/stats", requireAuth, async (req: any, res) => {
  const partnerId = partnerIdFromAuth(req.auth);
  // Authentication already succeeded. A user account lacks permission; its
  // credentials are not expired and must not trigger refresh / logout.
  if (!partnerId) return res.status(403).json({ error: "Réservé aux partenaires." });

  // Collect IDs of all events belonging to this partner
  const partnerEvents = await db
    .select({ id: eventsTable.id })
    .from(eventsTable)
    .where(eq(eventsTable.partnerId, partnerId));

  const eventIds = partnerEvents.map((e) => e.id);

  // Collect IDs of all venues belonging to this partner
  const partnerVenues = await db
    .select({ id: venuesTable.id })
    .from(venuesTable)
    .where(eq(venuesTable.partnerId, partnerId));

  const venueIds = partnerVenues.map((v) => v.id);

  let reviewCount = 0;
  let averageRating: number | null = null;

  // Query only approved reviews — matches what is publicly visible
  const allRows: { rating: number }[] = [];

  if (eventIds.length > 0) {
    const rows = await db
      .select({ rating: reviewsTable.rating })
      .from(reviewsTable)
      .where(and(
        eq(reviewsTable.itemType, "event"),
        inArray(reviewsTable.itemId, eventIds),
        eq(reviewsTable.status, "approved"),
      ));
    allRows.push(...rows.map((r) => ({ rating: Number(r.rating) })));
  }

  if (venueIds.length > 0) {
    const rows = await db
      .select({ rating: reviewsTable.rating })
      .from(reviewsTable)
      .where(and(
        eq(reviewsTable.itemType, "venue"),
        inArray(reviewsTable.itemId, venueIds),
        eq(reviewsTable.status, "approved"),
      ));
    allRows.push(...rows.map((r) => ({ rating: Number(r.rating) })));
  }

  reviewCount = allRows.length;
  if (reviewCount > 0) {
    const sum = allRows.reduce((acc, r) => acc + r.rating, 0);
    averageRating = Math.round((sum / reviewCount) * 10) / 10;
  }

  return res.json({ reviewCount, averageRating });
});

/* ─── Partner: in-app notification inbox ─────────────────────────────────── */

// GET /api/partners/me/notifications — fetch recent notifications (newest first)
router.get("/partners/me/notifications", requireAuth, async (req: any, res) => {
  const partnerId = partnerIdFromAuth(req.auth);
  if (partnerId == null) return res.status(403).json({ error: "Réservé aux partenaires." });

  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? "50"), 10) || 50));
  const offset = Math.max(0, parseInt(String(req.query.offset ?? "0"), 10) || 0);

  const rows = await db
    .select()
    .from(partnerNotificationsTable)
    .where(eq(partnerNotificationsTable.partnerId, partnerId))
    .orderBy(desc(partnerNotificationsTable.createdAt))
    .limit(limit)
    .offset(offset);

  const unreadCount = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(partnerNotificationsTable)
    .where(and(eq(partnerNotificationsTable.partnerId, partnerId), isNull(partnerNotificationsTable.readAt)))
    .then((r) => r[0]?.count ?? 0);

  return res.json({ notifications: rows, unreadCount });
});

// PATCH /api/partners/me/notifications/read — mark notifications as read
// Body: { ids?: number[] } — if omitted, mark all as read
router.patch("/partners/me/notifications/read", requireAuth, async (req: any, res) => {
  const partnerId = partnerIdFromAuth(req.auth);
  if (partnerId == null) return res.status(403).json({ error: "Réservé aux partenaires." });

  const ids: number[] | undefined = req.body?.ids;
  const now = new Date();

  if (Array.isArray(ids) && ids.length > 0) {
    await db
      .update(partnerNotificationsTable)
      .set({ readAt: now })
      .where(and(
        eq(partnerNotificationsTable.partnerId, partnerId),
        isNull(partnerNotificationsTable.readAt),
        inArray(partnerNotificationsTable.id, ids),
      ));
  } else {
    // mark all unread
    await db
      .update(partnerNotificationsTable)
      .set({ readAt: now })
      .where(and(
        eq(partnerNotificationsTable.partnerId, partnerId),
        isNull(partnerNotificationsTable.readAt),
      ));
  }

  return res.json({ message: "Notifications marquées comme lues." });
});

export default router;
