/** Bound the whole operation, including token refresh and response parsing. */
export async function withVideoAdTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  message: string,
  timeoutMs = 30_000,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(message));
          controller.abort();
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Upload signed bytes without attaching the admin bearer token. */
export function uploadAdVideo(
  url: string,
  file: File,
  options: {
    signal: AbortSignal;
    onProgress: (percent: number) => void;
    timeoutMs?: number;
  },
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      reject(new Error("Transfert annulé. La publicité n’a pas été enregistrée."));
      return;
    }
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const cleanup = () => {
      options.signal.removeEventListener("abort", abort);
      xhr.onload = null;
      xhr.onerror = null;
      xhr.ontimeout = null;
      xhr.onabort = null;
      xhr.upload.onprogress = null;
    };
    const fail = (message: string) => {
      cleanup();
      reject(new Error(message));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        cleanup();
        resolve();
      } else if (xhr.status === 413) {
        fail("Le serveur refuse la taille de la vidéo (HTTP 413). Limite : 20 Mo ; la limite du proxy doit aussi l’autoriser.");
      } else if (xhr.status === 403 || xhr.status === 410) {
        fail("L’autorisation de transfert a expiré ou a été refusée. Relancez le transfert.");
      } else {
        fail(`Le transfert vidéo a échoué (HTTP ${xhr.status}). La publicité n’a pas été enregistrée.`);
      }
    };
    xhr.onerror = () => fail("Transfert interrompu : vérifiez votre connexion et l’accès au serveur de stockage.");
    xhr.ontimeout = () => fail("Le transfert vidéo a dépassé 2 minutes. Vérifiez votre connexion ou essayez une vidéo plus légère.");
    xhr.onabort = () => fail("Transfert annulé. La publicité n’a pas été enregistrée.");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        options.onProgress(Math.min(100, Math.round(event.loaded * 100 / event.total)));
      }
    };
    try {
      xhr.open("PUT", url);
      xhr.timeout = options.timeoutMs ?? 120_000;
      xhr.setRequestHeader("Content-Type", "video/mp4");
      options.signal.addEventListener("abort", abort, { once: true });
      xhr.send(file);
    } catch {
      fail("Impossible de démarrer le transfert vidéo. Vérifiez l’accès au serveur de stockage.");
    }
  });
}
