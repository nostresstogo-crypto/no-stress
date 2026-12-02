import { db, venueVideoFileCleanupTable } from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { ObjectStorageService } from "./objectStorage.js";
import { logger } from "./logger.js";

const storage = new ObjectStorageService();
let running = false;

export async function removeRetiredVenueVideo(objectPath: string): Promise<void> {
  await storage.deleteObjectEntityFile(objectPath);
  await db.delete(venueVideoFileCleanupTable)
    .where(eq(venueVideoFileCleanupTable.objectPath, objectPath));
}

export async function cleanRetiredVenueVideos(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const pending = await db.select().from(venueVideoFileCleanupTable)
      .orderBy(asc(venueVideoFileCleanupTable.createdAt)).limit(50);
    for (const file of pending) {
      try {
        await removeRetiredVenueVideo(file.objectPath);
      } catch (error) {
        logger.warn({ err: error }, "Retired venue video cleanup will be retried");
      }
    }
  } catch (error) {
    logger.error({ err: error }, "Could not load retired venue video cleanup queue");
  } finally {
    running = false;
  }
}

export function startVenueVideoCleanupScheduler(): void {
  void cleanRetiredVenueVideos();
  setInterval(() => { void cleanRetiredVenueVideos(); }, 60_000).unref();
}
