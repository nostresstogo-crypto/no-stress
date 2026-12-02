import { Router, type IRouter, type Request, type Response, type NextFunction, raw } from "express";
import { Readable } from "stream";
import sharp from "sharp";
import { encode as blurhashEncode } from "blurhash";
import {
  ObjectStorageService,
  ObjectNotFoundError,
  verifyLocalUploadToken,
} from "../lib/objectStorage.js";

// 1 year cache for immutable images (append ?v= to bust)
const IMAGE_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=31536000, immutable",
} as const;

// 1 hour for transformed variants (size/quality can change)
const TRANSFORM_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
} as const;
const MAX_VIDEO_UPLOAD_BYTES = 20 * 1024 * 1024;

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
  });
}

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

router.post("/storage/uploads/request-url", async (req: Request, res: Response) => {
  const { name, size, contentType } = req.body || {};
  if (!name || typeof size !== "number" || !contentType) {
    return res.status(400).json({ error: "Missing or invalid required fields" });
  }
  if (size > 10 * 1024 * 1024) {
    return res.status(400).json({ error: "Le fichier ne doit pas dépasser 10 Mo." });
  }
  if (!/^image\//.test(contentType)) {
    return res.status(400).json({ error: "Seules les images sont autorisées." });
  }
  try {
    const uploadURL = await objectStorageService.getObjectEntityUploadURL();
    const objectPath = objectStorageService.normalizeObjectEntityPath(uploadURL);
    return res.json({ uploadURL, objectPath, metadata: { name, size, contentType } });
  } catch (error) {
    (req as any).log?.error({ err: error }, "Error generating upload URL");
    return res.status(500).json({ error: "Failed to generate upload URL" });
  }
});

/**
 * Local-driver upload sink. The mobile client receives a presigned URL from
 * /storage/uploads/request-url and PUTs the raw image bytes here.
 *
 *   PUT /storage/uploads/local/:id?exp=<epoch>&token=<hmac>
 *
 * No auth middleware: the HMAC token is the auth.
 */
router.put(
  "/storage/uploads/local/:id",
  raw({ type: "*/*", limit: "10mb" }),
  async (req: Request, res: Response) => {
    try {
      const id = String((req.params as any).id || "");
      const exp = Number(req.query.exp);
      const token = String(req.query.token || "");
      if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
        return res.status(400).json({ error: "Invalid id" });
      }
      if (!exp || !token) {
        return res.status(400).json({ error: "Missing exp/token" });
      }
      if (Math.floor(Date.now() / 1000) > exp) {
        return res.status(410).json({ error: "Upload URL expired" });
      }
      if (!verifyLocalUploadToken(id, exp, token)) {
        return res.status(403).json({ error: "Invalid token" });
      }

      const body = req.body as Buffer | undefined;
      if (!body || !Buffer.isBuffer(body) || body.length === 0) {
        return res.status(400).json({ error: "Empty body" });
      }
      if (body.length > 10 * 1024 * 1024) {
        return res.status(413).json({ error: "Payload too large" });
      }
      const contentType = req.headers["content-type"] || "application/octet-stream";
      if (!/^image\//.test(String(contentType))) {
        return res.status(400).json({ error: "Only images are allowed" });
      }

      const stream = Readable.from(body);
      try {
        const { objectPath } = await objectStorageService.writeLocalUpload(
          id,
          stream,
          String(contentType),
        );
        // Generate blurhash from the uploaded image (best-effort, never blocks the response on failure)
        let blurhash: string | null = null;
        try {
          const { data, info } = await sharp(body)
            .resize(32, 32, { fit: "cover", withoutEnlargement: false })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          blurhash = blurhashEncode(
            new Uint8ClampedArray(data.buffer),
            info.width,
            info.height,
            4,
            3,
          );
        } catch {
          // blurhash generation failure is non-fatal
        }
        return res.status(200).json({ ok: true, objectPath, blurhash });
      } catch (e: any) {
        if (e?.code === "EEXIST") {
          // Token replay or concurrent upload to the same id.
          return res.status(409).json({ error: "Object already exists" });
        }
        throw e;
      }
    } catch (error) {
      (req as any).log?.error({ err: error }, "Error writing local upload");
      return res.status(500).json({ error: "Failed to write upload" });
    }
  },
);

// Admin video uploads use a separate signed route so a public image-upload URL
// cannot be reused to place arbitrary video files on the server.
router.put(
  "/storage/video-uploads/local/:id",
  (req: Request, res: Response, next: NextFunction) => {
    // Completion-only HTTP logs cannot tell a request that never reached
    // Express from one stuck reading its body or writing to disk.
    // Never log the signed URL, query string or authentication headers.
    const started = Date.now();
    req.log?.info({
      uploadId: String(req.params.id),
      contentLength: req.headers["content-length"],
      stage: "request_started",
    }, "Local video upload started");
    req.once("aborted", () => {
      req.log?.warn({ uploadId: String(req.params.id), elapsedMs: Date.now() - started }, "Local video upload body interrupted");
    });
    res.once("close", () => {
      if (!res.writableFinished) {
        req.log?.warn({ uploadId: String(req.params.id), elapsedMs: Date.now() - started }, "Local video upload response interrupted");
      }
    });
    next();
  },
  raw({ type: "*/*", limit: MAX_VIDEO_UPLOAD_BYTES }),
  async (req: Request, res: Response) => {
    try {
      const id = String((req.params as any).id || "");
      const exp = Number(req.query.exp);
      const token = String(req.query.token || "");
      if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
        res.status(400).json({ error: "Identifiant de fichier invalide." });
        return;
      }
      if (!exp || !token) {
        res.status(400).json({ error: "URL de téléversement invalide." });
        return;
      }
      if (Math.floor(Date.now() / 1000) > exp) {
        res.status(410).json({ error: "URL de téléversement expirée." });
        return;
      }
      if (!verifyLocalUploadToken(id, exp, token, "video")) {
        res.status(403).json({ error: "URL de téléversement non autorisée." });
        return;
      }

      const body = req.body as Buffer | undefined;
      if (!body || !Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: "La vidéo est vide." });
        return;
      }
      if (body.length > MAX_VIDEO_UPLOAD_BYTES) {
        res.status(413).json({ error: "La vidéo ne doit pas dépasser 20 Mo." });
        return;
      }
      const contentType = String(req.headers["content-type"] || "");
      if (contentType.toLowerCase() !== "video/mp4" || !isMp4Buffer(body)) {
        res.status(400).json({ error: "Seules les vidéos MP4 valides sont acceptées." });
        return;
      }

      req.log?.info({ uploadId: id, bytes: body.length, stage: "body_received" }, "Local video upload body received");
      try {
        const { objectPath } = await objectStorageService.writeLocalUpload(
          id,
          Readable.from(body),
          contentType,
        );
        req.log?.info({ uploadId: id, bytes: body.length, stage: "file_saved" }, "Local video upload file saved");
        res.status(200).json({ ok: true, objectPath });
      } catch (error: any) {
        if (error?.code === "EEXIST") {
          res.status(409).json({ error: "Ce fichier a déjà été téléversé." });
          return;
        }
        throw error;
      }
    } catch (error) {
      (req as any).log?.error({ err: error }, "Error writing local video upload");
      res.status(500).json({ error: "Impossible d'enregistrer la vidéo." });
    }
  },
);

/**
 * GET /api/storage/transform?path=/storage/objects/...&w=400&h=300&q=80
 *
 * Redimensionne une image stockée avec sharp et retourne du WebP.
 * Paramètres:
 *   path  — chemin relatif commençant par /storage/ (ex: /storage/objects/uploads/abc)
 *   w     — largeur cible en pixels (obligatoire)
 *   h     — hauteur cible en pixels (optionnel, crop centré si fourni avec w)
 *   q     — qualité WebP 1-100 (défaut 80)
 */
router.get("/storage/transform", async (req: Request, res: Response) => {
  try {
    const storagePath = String(req.query.path || "");
    const w = parseInt(String(req.query.w || "0"), 10);
    const h = req.query.h ? parseInt(String(req.query.h), 10) : undefined;
    const q = Math.min(100, Math.max(1, parseInt(String(req.query.q || "80"), 10)));

    if (!storagePath.startsWith("/storage/")) {
      return res.status(400).json({ error: "path must start with /storage/" });
    }
    if (!w || w < 1 || w > 4000) {
      return res.status(400).json({ error: "w must be between 1 and 4000" });
    }
    if (h !== undefined && (h < 1 || h > 4000)) {
      return res.status(400).json({ error: "h must be between 1 and 4000" });
    }

    // Résolution du fichier selon le type de chemin
    let objectFile;
    if (storagePath.startsWith("/storage/objects/")) {
      const wildcardPath = storagePath.slice("/storage/objects/".length);
      const objectPath = `/objects/${wildcardPath}`;
      objectFile = await objectStorageService.getObjectEntityFile(objectPath);
    } else if (storagePath.startsWith("/storage/public-objects/")) {
      const filePath = storagePath.slice("/storage/public-objects/".length);
      objectFile = await objectStorageService.searchPublicObject(filePath);
      if (!objectFile) return res.status(404).json({ error: "File not found" });
    } else {
      return res.status(400).json({ error: "Unsupported storage path" });
    }

    const srcStream = objectFile.createReadStream();
    const srcBuffer = await streamToBuffer(srcStream);

    let transformer = sharp(srcBuffer).resize({
      width: w,
      height: h,
      fit: h ? "cover" : "inside",
      withoutEnlargement: true,
      position: "centre",
    });
    transformer = transformer.webp({ quality: q });

    const output = await transformer.toBuffer();

    Object.entries(TRANSFORM_CACHE_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
    res.setHeader("Content-Type", "image/webp");
    res.setHeader("Vary", "Accept");
    return res.status(200).send(output);
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      return res.status(404).json({ error: "Object not found" });
    }
    (req as any).log?.error({ err: error }, "Error transforming image");
    return res.status(500).json({ error: "Failed to transform image" });
  }
});

function parseByteRange(header: string, size: number): { start: number; end: number } | null {
  if (size <= 0 || !header.startsWith("bytes=") || header.includes(",")) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;

  let start: number;
  let end: number;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) {
    return null;
  }
  return { start, end: Math.min(end, size - 1) };
}

async function streamObject(req: Request, res: Response, file: Awaited<ReturnType<ObjectStorageService["getObjectEntityFile"]>>) {
  const size = await file.getSize();
  let range: { start: number; end: number } | undefined;
  if (req.headers.range) {
    const parsed = size == null ? null : parseByteRange(req.headers.range, size);
    if (!parsed || size == null) {
      res.setHeader("Accept-Ranges", "bytes");
      if (size != null) res.setHeader("Content-Range", `bytes */${size}`);
      res.status(416).end();
      return;
    }
    range = parsed;
  }
  const response = await objectStorageService.downloadObject(file, 300, range);
  res.status(response.status);
  response.headers.forEach((value, key) => res.setHeader(key, value));
  const contentType = (await file.getContentType()) || "application/octet-stream";
  res.setHeader("Cache-Control", contentType.startsWith("video/") ? "public, max-age=300" : IMAGE_CACHE_HEADERS["Cache-Control"]);
  if (response.body) {
    Readable.fromWeb(response.body as any).pipe(res);
  } else {
    res.end();
  }
}

function isMp4Buffer(body: Buffer): boolean {
  return body.length >= 12 && body.toString("ascii", 4, 8) === "ftyp";
}

router.get("/storage/public-objects/*filePath", async (req: Request, res: Response) => {
  try {
    const raw = (req.params as any).filePath;
    const filePath = Array.isArray(raw) ? raw.join("/") : raw;
    const file = await objectStorageService.searchPublicObject(filePath);
    if (!file) return res.status(404).json({ error: "File not found" });
    await streamObject(req, res, file as any);
    return;
  } catch (error) {
    (req as any).log?.error({ err: error }, "Error serving public object");
    return res.status(500).json({ error: "Failed to serve public object" });
  }
});

router.get("/storage/objects/*path", async (req: Request, res: Response) => {
  try {
    const raw = (req.params as any).path;
    const wildcardPath = Array.isArray(raw) ? raw.join("/") : raw;
    const objectPath = `/objects/${wildcardPath}`;
    const objectFile = await objectStorageService.getObjectEntityFile(objectPath);
    await streamObject(req, res, objectFile);
    return;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      return res.status(404).json({ error: "Object not found" });
    }
    (req as any).log?.error({ err: error }, "Error serving object");
    return res.status(500).json({ error: "Failed to serve object" });
  }
});

export default router;
