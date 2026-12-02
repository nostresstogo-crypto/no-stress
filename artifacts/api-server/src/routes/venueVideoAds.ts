import { Router, type IRouter, type Request, type Response } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  db,
  venueVideoFileCleanupTable,
  venueVideoAdsTable,
  venuesTable,
} from "@workspace/db";
import {
  CreateAdminVenueVideoAdBody,
  GetVenueVideoAdsResponse,
  ListAdminVenueVideoAdsResponse,
  RequestAdminVenueVideoAdUploadBody,
  RequestAdminVenueVideoAdUploadResponse,
  UpdateAdminVenueVideoAdBody,
  UpdateAdminVenueVideoAdParams,
  UpdateAdminVenueVideoAdResponse,
} from "@workspace/api-zod";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage.js";
import { getActivePartnerIds } from "../lib/subscriptions.js";
import { removeRetiredVenueVideo } from "../lib/venueVideoCleanup.js";
import { requireAdmin } from "./admin.js";

const router: IRouter = Router();
const objectStorage = new ObjectStorageService();
const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
const OBJECT_PATH_RE = /^\/objects\/uploads\/[A-Za-z0-9_-]+$/;

type JoinedAd = {
  ad: typeof venueVideoAdsTable.$inferSelect;
  venueName: string;
  venueCity: string;
};

function serialize(row: JoinedAd) {
  return {
    id: String(row.ad.id),
    venueId: String(row.ad.venueId),
    venueName: row.venueName,
    venueCity: row.venueCity,
    videoObjectPath: row.ad.videoObjectPath,
    isActive: row.ad.isActive,
    createdAt: row.ad.createdAt.toISOString(),
    updatedAt: row.ad.updatedAt.toISOString(),
  };
}

async function findVideoObject(path: string) {
  if (!OBJECT_PATH_RE.test(path)) throw new ObjectNotFoundError();
  const object = await objectStorage.getObjectEntityFile(path);
  const size = await object.getSize();
  const contentType = await object.getContentType();
  if (!size || size > MAX_VIDEO_BYTES || contentType !== "video/mp4") {
    throw new Error("Le fichier n'est pas une vidéo MP4 valide ou dépasse 20 Mo.");
  }
  const chunks: Buffer[] = [];
  for await (const chunk of object.createReadStream({ start: 0, end: 11 }) as any) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const signature = Buffer.concat(chunks);
  if (signature.length < 12 || signature.toString("ascii", 4, 8) !== "ftyp") {
    throw new Error("Le contenu du fichier n'est pas un MP4 valide.");
  }
  return object;
}

async function venueExists(venueId: number): Promise<boolean> {
  const [venue] = await db
    .select({ id: venuesTable.id })
    .from(venuesTable)
    .where(eq(venuesTable.id, venueId))
    .limit(1);
  return Boolean(venue);
}

router.get("/venue-video-ads", async (_req: Request, res: Response): Promise<void> => {
  // Apply the same visibility rules as the public venue list/detail endpoint.
  const activePartnerIds = await getActivePartnerIds();
  if (!activePartnerIds.length) {
    res.json(GetVenueVideoAdsResponse.parse({ ads: [] }));
    return;
  }
  const rows = await db
    .select({
      ad: venueVideoAdsTable,
      venueName: venuesTable.name,
      venueCity: venuesTable.city,
    })
    .from(venueVideoAdsTable)
    .innerJoin(venuesTable, eq(venueVideoAdsTable.venueId, venuesTable.id))
    .where(and(
      eq(venueVideoAdsTable.isActive, true),
      eq(venuesTable.status, "approved"),
      inArray(venuesTable.partnerId, activePartnerIds),
    ))
    .orderBy(desc(venueVideoAdsTable.createdAt));

  res.json(GetVenueVideoAdsResponse.parse({ ads: rows.map(serialize) }));
});

router.post(
  "/admin/venue-video-ads/upload-url",
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = RequestAdminVenueVideoAdUploadBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Fichier invalide. Choisissez une vidéo MP4 de 20 Mo maximum." });
      return;
    }
    const { name, size, contentType } = parsed.data;
    if (
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > MAX_VIDEO_BYTES ||
      !name.toLowerCase().endsWith(".mp4") ||
      contentType !== "video/mp4"
    ) {
      res.status(400).json({ error: "Seules les vidéos MP4 de 20 Mo maximum sont acceptées." });
      return;
    }

    try {
      const uploadURL = await objectStorage.getObjectEntityUploadURL("video");
      const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
      res.json(RequestAdminVenueVideoAdUploadResponse.parse({ uploadURL, objectPath }));
    } catch (error) {
      (req as any).log?.error({ err: error }, "Could not create venue video upload URL");
      res.status(500).json({ error: "Impossible de préparer le téléversement." });
    }
  },
);

router.get(
  "/admin/venue-video-ads",
  requireAdmin,
  async (_req: Request, res: Response): Promise<void> => {
    const rows = await db
      .select({
        ad: venueVideoAdsTable,
        venueName: venuesTable.name,
        venueCity: venuesTable.city,
      })
      .from(venueVideoAdsTable)
      .innerJoin(venuesTable, eq(venueVideoAdsTable.venueId, venuesTable.id))
      .orderBy(desc(venueVideoAdsTable.createdAt));
    res.json(ListAdminVenueVideoAdsResponse.parse({ ads: rows.map(serialize) }));
  },
);

router.post(
  "/admin/venue-video-ads",
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = CreateAdminVenueVideoAdBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Un lieu et une vidéo MP4 sont obligatoires." });
      return;
    }

    const venueId = Number(parsed.data.venueId);
    if (!Number.isSafeInteger(venueId) || venueId <= 0 || !(await venueExists(venueId))) {
      res.status(400).json({ error: "Le lieu sélectionné n'existe pas." });
      return;
    }
    if (!OBJECT_PATH_RE.test(parsed.data.videoObjectPath)) {
      res.status(400).json({ error: "Le chemin de la vidéo est invalide." });
      return;
    }

    const [existingObject] = await db
      .select({ id: venueVideoAdsTable.id })
      .from(venueVideoAdsTable)
      .where(eq(venueVideoAdsTable.videoObjectPath, parsed.data.videoObjectPath))
      .limit(1);
    if (existingObject) {
      res.status(409).json({ error: "Cette vidéo est déjà associée à une publicité." });
      return;
    }

    try {
      await findVideoObject(parsed.data.videoObjectPath);
      const [ad] = await db
        .insert(venueVideoAdsTable)
        .values({
          venueId,
          videoObjectPath: parsed.data.videoObjectPath,
          isActive: parsed.data.isActive ?? true,
        })
        .returning();
      const [venue] = await db
        .select({ name: venuesTable.name, city: venuesTable.city })
        .from(venuesTable)
        .where(eq(venuesTable.id, venueId))
        .limit(1);
      res.status(201).json(UpdateAdminVenueVideoAdResponse.parse({
        id: String(ad.id),
        venueId: String(ad.venueId),
        venueName: venue!.name,
        venueCity: venue!.city,
        videoObjectPath: ad.videoObjectPath,
        isActive: ad.isActive,
        createdAt: ad.createdAt.toISOString(),
        updatedAt: ad.updatedAt.toISOString(),
      }));
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        res.status(400).json({ error: "La vidéo n'a pas été téléversée ou n'est plus disponible." });
        return;
      }
      if (error instanceof Error && /MP4|20 Mo/.test(error.message)) {
        res.status(400).json({ error: error.message });
        return;
      }
      (req as any).log?.error({ err: error }, "Could not create venue video ad");
      res.status(500).json({ error: "Impossible d'enregistrer la publicité." });
    }
  },
);

router.patch(
  "/admin/venue-video-ads/:id",
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const params = UpdateAdminVenueVideoAdParams.safeParse(req.params);
    const parsed = UpdateAdminVenueVideoAdBody.safeParse(req.body);
    const id = Number(params.success ? params.data.id : NaN);
    if (!params.success || !Number.isSafeInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({ error: "Modification invalide." });
      return;
    }
    if (
      parsed.data.venueId === undefined &&
      parsed.data.videoObjectPath === undefined &&
      parsed.data.isActive === undefined
    ) {
      res.status(400).json({ error: "Aucune modification fournie." });
      return;
    }

    const [existing] = await db
      .select()
      .from(venueVideoAdsTable)
      .where(eq(venueVideoAdsTable.id, id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Publicité introuvable." });
      return;
    }

    const venueId = parsed.data.venueId === undefined ? existing.venueId : Number(parsed.data.venueId);
    if (!Number.isSafeInteger(venueId) || venueId <= 0 || !(await venueExists(venueId))) {
      res.status(400).json({ error: "Le lieu sélectionné n'existe pas." });
      return;
    }
    const nextPath = parsed.data.videoObjectPath ?? existing.videoObjectPath;
    if (!OBJECT_PATH_RE.test(nextPath)) {
      res.status(400).json({ error: "Le chemin de la vidéo est invalide." });
      return;
    }
    if (nextPath !== existing.videoObjectPath) {
      const [duplicate] = await db
        .select({ id: venueVideoAdsTable.id })
        .from(venueVideoAdsTable)
        .where(eq(venueVideoAdsTable.videoObjectPath, nextPath))
        .limit(1);
      if (duplicate) {
        res.status(409).json({ error: "Cette vidéo est déjà associée à une publicité." });
        return;
      }
      try {
        await findVideoObject(nextPath);
      } catch (error) {
        res.status(400).json({
          error: error instanceof Error ? error.message : "La nouvelle vidéo est invalide.",
        });
        return;
      }
    }

    const updated = await db.transaction(async (tx) => {
      const [saved] = await tx.update(venueVideoAdsTable)
        .set({
          venueId,
          videoObjectPath: nextPath,
          ...(parsed.data.isActive === undefined ? {} : { isActive: parsed.data.isActive }),
          updatedAt: new Date(),
        })
        .where(eq(venueVideoAdsTable.id, id))
        .returning();
      if (nextPath !== existing.videoObjectPath) {
        await tx.insert(venueVideoFileCleanupTable)
          .values({ objectPath: existing.videoObjectPath })
          .onConflictDoNothing();
      }
      return saved;
    });

    if (nextPath !== existing.videoObjectPath) {
      try {
        await removeRetiredVenueVideo(existing.videoObjectPath);
      } catch (error) {
        (req as any).log?.error(
          { err: error, adId: id },
          "Old venue ad video cleanup queued for retry",
        );
      }
    }

    const [venue] = await db
      .select({ name: venuesTable.name, city: venuesTable.city })
      .from(venuesTable)
      .where(eq(venuesTable.id, venueId))
      .limit(1);
    res.json(UpdateAdminVenueVideoAdResponse.parse({
      id: String(updated.id),
      venueId: String(updated.venueId),
      venueName: venue!.name,
      venueCity: venue!.city,
      videoObjectPath: updated.videoObjectPath,
      isActive: updated.isActive,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    }));
  },
);

router.delete(
  "/admin/venue-video-ads/:id",
  requireAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      res.status(400).json({ error: "Identifiant invalide." });
      return;
    }
    const [existing] = await db
      .select()
      .from(venueVideoAdsTable)
      .where(eq(venueVideoAdsTable.id, id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Publicité introuvable." });
      return;
    }

    // Hide the ad first. If storage is temporarily unavailable, the inactive
    // row remains so deletion can safely be retried from the admin panel.
    await db
      .update(venueVideoAdsTable)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(venueVideoAdsTable.id, id));
    try {
      await objectStorage.deleteObjectEntityFile(existing.videoObjectPath);
    } catch (error) {
      (req as any).log?.error({ err: error, adId: id }, "Venue ad video deletion failed");
      res.status(500).json({ error: "La vidéo n'a pas pu être supprimée. Réessayez." });
      return;
    }
    await db.delete(venueVideoAdsTable).where(eq(venueVideoAdsTable.id, id));
    res.status(204).end();
  },
);

export default router;
