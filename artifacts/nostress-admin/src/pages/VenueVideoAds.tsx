import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateAdminVenueVideoAd,
  useDeleteAdminVenueVideoAd,
  useGetAdminVenues,
  useListAdminVenueVideoAds,
  useRequestAdminVenueVideoAdUpload,
  useUpdateAdminVenueVideoAd,
  getGetAdminVenuesQueryKey,
  getListAdminVenueVideoAdsQueryKey,
  createAdminVenueVideoAd,
  updateAdminVenueVideoAd,
  requestAdminVenueVideoAdUpload,
  type VenueVideoAd,
} from "@workspace/api-client-react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clapperboard,
  Clock3,
  Film,
  MapPin,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { getAdminAssetUrl, getAdminVideoUploadUrl } from "@/lib/api";
import { uploadAdVideo, withVideoAdTimeout } from "@/lib/videoAdUpload";

const formSchema = z.object({
  venueId: z.string().min(1, "Sélectionnez un lieu existant."),
  isActive: z.boolean(),
});
type FormValues = z.infer<typeof formSchema>;

const MAX_SIZE = 20 * 1024 * 1024;

function formatDate(date: string) {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(date));
}

function formatSize(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Une erreur est survenue. Réessayez.";
}

export default function VenueVideoAds() {
  const queryClient = useQueryClient();
  const adsQuery = useListAdminVenueVideoAds();
  const venuesQuery = useGetAdminVenues();
  const createAd = useCreateAdminVenueVideoAd({
    mutation: {
      retry: false,
      mutationFn: ({ data }) => withVideoAdTimeout(
        (signal) => createAdminVenueVideoAd(data, { signal }),
        "Le serveur ne confirme pas l’enregistrement. Actualisez la liste avant de réessayer pour éviter un doublon.",
      ),
    },
  });
  const updateAd = useUpdateAdminVenueVideoAd({
    mutation: {
      retry: false,
      mutationFn: ({ id, data }) => withVideoAdTimeout(
        (signal) => updateAdminVenueVideoAd(id, data, { signal }),
        "Le serveur ne confirme pas la modification. Actualisez la liste pour vérifier son résultat.",
      ),
    },
  });
  const deleteAd = useDeleteAdminVenueVideoAd();
  const requestUpload = useRequestAdminVenueVideoAdUpload({
    mutation: {
      retry: false,
      mutationFn: ({ data }) => withVideoAdTimeout(
        (signal) => requestAdminVenueVideoAdUpload(data, { signal }),
        "La préparation du transfert a dépassé 30 secondes. Vérifiez votre connexion puis réessayez.",
      ),
    },
  });
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { venueId: "", isActive: true },
  });
  const fileInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAd, setEditingAd] = useState<VenueVideoAd | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [previewAd, setPreviewAd] = useState<VenueVideoAd | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VenueVideoAd | null>(null);
  const [notice, setNotice] = useState<{ text: string; kind: "success" | "error" } | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  useEffect(() => () => uploadController.current?.abort(), []);

  const ads = adsQuery.data?.ads ?? [];
  const venues = venuesQuery.data?.venues ?? [];
  const filteredAds = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("fr");
    return ads.filter((ad) => {
      const matchesSearch = !query || `${ad.venueName} ${ad.venueCity}`.toLocaleLowerCase("fr").includes(query);
      const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? ad.isActive : !ad.isActive);
      return matchesSearch && matchesStatus;
    });
  }, [ads, search, statusFilter]);

  const activeCount = ads.filter((ad) => ad.isActive).length;
  const inactiveCount = ads.length - activeCount;
  const busy = form.formState.isSubmitting || createAd.isPending || updateAd.isPending || requestUpload.isPending;
  const showNotice = (text: string, kind: "success" | "error" = "success") => {
    setNotice({ text, kind });
    window.setTimeout(() => setNotice(null), 4200);
  };

  const refreshAds = async () => {
    await Promise.all([adsQuery.refetch(), venuesQuery.refetch()]);
  };

  const openCreate = () => {
    setEditingAd(null);
    setSelectedFile(null);
    setFileError("");
    setSubmitError("");
    setUploadProgress(null);
    form.reset({ venueId: "", isActive: true });
    setEditorOpen(true);
  };

  const openEdit = (ad: VenueVideoAd) => {
    setEditingAd(ad);
    setSelectedFile(null);
    setFileError("");
    setSubmitError("");
    setUploadProgress(null);
    form.reset({ venueId: ad.venueId, isActive: ad.isActive });
    setEditorOpen(true);
  };

  const pickFile = (file?: File) => {
    setFileError("");
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.type !== "video/mp4" || !file.name.toLowerCase().endsWith(".mp4")) {
      setSelectedFile(null);
      setFileError("Format non pris en charge. Choisissez une vidéo MP4.");
      return;
    }
    if (file.size > MAX_SIZE) {
      setSelectedFile(null);
      setFileError("La vidéo dépasse la limite de 20 Mo.");
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setFileError("La vidéo est vide. Choisissez un autre fichier.");
      return;
    }
    setSelectedFile(file);
  };

  const uploadSelectedFile = async (file: File) => {
    const upload = await requestUpload.mutateAsync({
      data: { name: file.name, size: file.size, contentType: "video/mp4" },
    });
    const controller = new AbortController();
    uploadController.current = controller;
    setUploadProgress(0);
    try {
      await uploadAdVideo(getAdminVideoUploadUrl(upload.uploadURL), file, {
        signal: controller.signal,
        onProgress: setUploadProgress,
      });
    } finally {
      uploadController.current = null;
      setUploadProgress(null);
    }
    return upload.objectPath;
  };

  const onSubmit = async (values: FormValues) => {
    setSubmitError("");
    if (!editingAd && !selectedFile) {
      setFileError("Ajoutez une vidéo MP4 pour créer cette publicité.");
      return;
    }
    try {
      const videoObjectPath = selectedFile
        ? await uploadSelectedFile(selectedFile)
        : editingAd?.videoObjectPath;
      if (!videoObjectPath) throw new Error("Le fichier vidéo est requis.");
      const data = { venueId: values.venueId, videoObjectPath, isActive: values.isActive };
      if (editingAd) {
        await updateAd.mutateAsync({ id: editingAd.id, data });
      } else {
        await createAd.mutateAsync({ data });
      }
      setEditorOpen(false);
      showNotice(editingAd ? "Publicité mise à jour." : "Publicité créée.");
      // Saving succeeded: a slow list refresh must not keep the editor blocked.
      void Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: getListAdminVenueVideoAdsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetAdminVenuesQueryKey() }),
      ]);
    } catch (error) {
      setSubmitError(errorMessage(error));
    }
  };

  const toggleActive = async (ad: VenueVideoAd) => {
    try {
      await updateAd.mutateAsync({ id: ad.id, data: { isActive: !ad.isActive } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListAdminVenueVideoAdsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetAdminVenuesQueryKey() }),
      ]);
      showNotice(ad.isActive ? "Publicité désactivée." : "Publicité activée.");
    } catch (error) {
      showNotice(errorMessage(error), "error");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteAd.mutateAsync({ id: deleteTarget.id });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListAdminVenueVideoAdsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetAdminVenuesQueryKey() }),
      ]);
      showNotice("Publicité supprimée.");
      setDeleteTarget(null);
    } catch (error) {
      showNotice(errorMessage(error), "error");
    }
  };

  const isLoading = adsQuery.isLoading || venuesQuery.isLoading;
  const queryError = adsQuery.error || venuesQuery.error;

  return (
    <AdminLayout>
      <div className="page-enter min-h-full px-4 py-6 md:px-8 md:py-9">
        {notice && (
          <div
            data-testid="status-notice"
            role="status"
            className={`fixed right-4 top-4 z-[70] flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-lg border px-4 py-3 text-sm shadow-xl ${
              notice.kind === "success"
                ? "border-emerald-400/25 bg-emerald-950/90 text-emerald-200"
                : "border-destructive/40 bg-destructive/15 text-red-200"
            }`}
          >
            {notice.kind === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            {notice.text}
            <button data-testid="button-dismiss-notice" aria-label="Fermer le message" onClick={() => setNotice(null)} className="ml-2 opacity-70 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="mx-auto max-w-[1400px]">
          <div className="mb-8 flex flex-col justify-between gap-5 border-b border-border/80 pb-7 md:flex-row md:items-end">
            <div>
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
                <span className="h-px w-7 bg-primary/70" />
                Opérations · Visibilité des lieux
              </div>
              <h1 className="text-3xl font-extrabold tracking-[-0.04em] text-foreground md:text-[2.6rem]" data-testid="heading-venue-video-ads">
                Publicités vidéo
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground md:text-base">
                Chaque vidéo reste rattachée à son lieu. Gérez ici les publicités diffusées dans le carrousel d’accueil de l’application.
              </p>
            </div>
            <Button data-testid="button-create-ad" onClick={openCreate} className="h-11 gap-2 self-start bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary/90 md:self-auto">
              <Plus className="h-4 w-4" />
              Ajouter une publicité
            </Button>
          </div>

          <section className="mb-7 grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Résumé des publicités">
            <div className="relative overflow-hidden rounded-xl border border-border/80 bg-card px-5 py-4" data-testid="metric-total-ads">
              <div className="absolute right-0 top-0 h-full w-1 bg-primary/70" />
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Créations enregistrées</p>
              <p className="mt-2 font-mono text-3xl tracking-tight text-foreground">{ads.length.toString().padStart(2, "0")}</p>
            </div>
            <div className="rounded-xl border border-emerald-400/15 bg-emerald-950/20 px-5 py-4" data-testid="metric-active-ads">
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-emerald-200/70">En diffusion</p>
              <p className="mt-2 font-mono text-3xl tracking-tight text-emerald-200">{activeCount.toString().padStart(2, "0")}</p>
            </div>
            <div className="rounded-xl border border-secondary/20 bg-secondary/[0.06] px-5 py-4" data-testid="metric-inactive-ads">
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-secondary/80">En pause</p>
              <p className="mt-2 font-mono text-3xl tracking-tight text-secondary">{inactiveCount.toString().padStart(2, "0")}</p>
            </div>
          </section>

          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                data-testid="input-search-ads"
                aria-label="Rechercher une publicité ou un lieu"
                placeholder="Rechercher un lieu..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="h-10 border-border/80 bg-card pl-9"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {([
                ["all", "Toutes", ads.length],
                ["active", "En diffusion", activeCount],
                ["inactive", "En pause", inactiveCount],
              ] as const).map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  data-testid={`filter-${value}`}
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={`rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    statusFilter === value
                      ? "border-primary/40 bg-primary/15 text-primary"
                      : "border-border bg-card/50 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  {label}<span className="ml-1.5 font-mono opacity-70">{count}</span>
                </button>
              ))}
              <Button data-testid="button-refresh-ads" variant="outline" size="sm" onClick={refreshAds} disabled={isLoading} className="ml-1 h-9 gap-2 border-border/80">
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
                Actualiser
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border/80 bg-card/60">
            <div className="flex items-center justify-between border-b border-border/70 px-4 py-3 md:px-5">
              <div className="flex items-center gap-2">
                <Clapperboard className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-bold text-foreground">Bibliothèque des publicités</h2>
              </div>
              <span data-testid="text-results-count" className="font-mono text-xs text-muted-foreground">{filteredAds.length} résultat{filteredAds.length > 1 ? "s" : ""}</span>
            </div>

            {isLoading ? (
              <div className="space-y-3 p-4 md:p-5" data-testid="loading-ads">
                {[0, 1, 2].map((item) => (
                  <div key={item} className="flex animate-pulse gap-4 rounded-lg border border-border/50 p-3">
                    <div className="h-[74px] w-32 shrink-0 rounded-md bg-muted/70" />
                    <div className="flex-1 space-y-3 py-2">
                      <div className="h-3 w-1/3 rounded bg-muted/70" />
                      <div className="h-3 w-1/4 rounded bg-muted/50" />
                    </div>
                  </div>
                ))}
              </div>
            ) : queryError ? (
              <div data-testid="error-ads" className="flex flex-col items-center px-5 py-12 text-center">
                <div className="mb-3 rounded-full border border-destructive/20 bg-destructive/10 p-3 text-destructive"><AlertCircle className="h-5 w-5" /></div>
                <p className="font-semibold text-foreground">Impossible de charger les publicités</p>
                <p className="mt-1 max-w-md text-sm text-muted-foreground">{errorMessage(queryError)}</p>
                <Button data-testid="button-retry-ads" variant="outline" className="mt-4 gap-2" onClick={refreshAds}>
                  <RefreshCw className="h-4 w-4" /> Réessayer
                </Button>
              </div>
            ) : filteredAds.length === 0 ? (
              <div data-testid="empty-ads" className="flex flex-col items-center px-5 py-14 text-center">
                <div className="relative mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/20 bg-primary/[0.08]">
                  {search || statusFilter !== "all" ? <Search className="h-7 w-7 text-primary/80" /> : <Film className="h-7 w-7 text-primary/80" />}
                  <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-card bg-secondary" />
                </div>
                <p className="font-semibold text-foreground">{ads.length === 0 ? "La bibliothèque est encore vide" : "Aucun résultat pour ces critères"}</p>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                  {ads.length === 0 ? "Ajoutez une première vidéo et reliez-la à un lieu existant pour commencer." : "Modifiez votre recherche ou choisissez un autre statut."}
                </p>
                {ads.length === 0 && <Button data-testid="button-create-first-ad" onClick={openCreate} className="mt-5 gap-2"><Plus className="h-4 w-4" /> Ajouter une publicité</Button>}
              </div>
            ) : (
              <div className="divide-y divide-border/60">
                {filteredAds.map((ad, index) => (
                  <article key={ad.id} data-testid={`row-ad-${ad.id}`} className="group flex flex-col gap-4 px-4 py-4 transition-colors hover:bg-muted/[0.12] sm:flex-row sm:items-center md:px-5" style={{ animationDelay: `${Math.min(index * 45, 250)}ms` }}>
                    <button
                      data-testid={`button-preview-ad-${ad.id}`}
                      type="button"
                      aria-label={`Prévisualiser la publicité de ${ad.venueName}`}
                      onClick={() => setPreviewAd(ad)}
                      className="relative h-[92px] w-full shrink-0 overflow-hidden rounded-lg border border-border bg-[#11131d] text-left sm:w-40"
                    >
                      <video src={getAdminAssetUrl(ad.videoObjectPath)} preload="metadata" muted playsInline className="h-full w-full object-cover opacity-70 transition-opacity group-hover:opacity-90" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/15">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/35 bg-black/45 text-white backdrop-blur-sm"><Play className="ml-0.5 h-4 w-4 fill-current" /></span>
                      </span>
                      <span className="absolute bottom-1.5 left-2 flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-white/80"><Video className="h-3 w-3" /> MP4</span>
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 data-testid={`text-ad-venue-${ad.id}`} className="truncate text-[15px] font-bold tracking-[-0.02em] text-foreground">{ad.venueName}</h3>
                        <span data-testid={`status-ad-${ad.id}`} className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                          ad.isActive ? "border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-300" : "border-secondary/20 bg-secondary/[0.07] text-secondary"
                        }`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${ad.isActive ? "bg-emerald-300" : "bg-secondary"}`} />
                          {ad.isActive ? "En diffusion" : "En pause"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 text-primary/80" />{ad.venueCity || "Ville non renseignée"}</span>
                        <span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" />Modifiée le {formatDate(ad.updatedAt)}</span>
                      </div>
                      <p data-testid={`text-video-path-${ad.id}`} title={ad.videoObjectPath} className="mt-2 max-w-[520px] truncate font-mono text-[10px] text-muted-foreground/65">{ad.videoObjectPath}</p>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border/50 pt-3 sm:justify-end sm:border-0 sm:pt-0">
                      <label htmlFor={`active-${ad.id}`} className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                        <span>{ad.isActive ? "Active" : "Inactive"}</span>
                        <Switch
                          id={`active-${ad.id}`}
                          data-testid={`switch-active-ad-${ad.id}`}
                          checked={ad.isActive}
                          onCheckedChange={() => void toggleActive(ad)}
                          disabled={updateAd.isPending}
                          aria-label={`${ad.isActive ? "Désactiver" : "Activer"} la publicité ${ad.venueName}`}
                        />
                      </label>
                      <span className="mx-1 hidden h-7 w-px bg-border sm:block" />
                      <div className="flex gap-1">
                        <Button data-testid={`button-edit-ad-${ad.id}`} variant="ghost" size="icon" aria-label={`Modifier ${ad.venueName}`} onClick={() => openEdit(ad)} className="h-9 w-9 text-muted-foreground hover:text-primary">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button data-testid={`button-delete-ad-${ad.id}`} variant="ghost" size="icon" aria-label={`Supprimer ${ad.venueName}`} onClick={() => setDeleteTarget(ad)} className="h-9 w-9 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-border/60 bg-card/35 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-secondary" />
            Les vidéos doivent être au format MP4 et ne pas dépasser 20 Mo. Une publicité active est visible sur la fiche du lieu associé.
          </div>
        </div>
      </div>

      <Dialog open={editorOpen} onOpenChange={(open) => { if (!busy) setEditorOpen(open); }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto border-border bg-card sm:max-w-xl">
          <DialogHeader>
            <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Clapperboard className="h-5 w-5" /></div>
            <DialogTitle className="text-xl">{editingAd ? "Modifier la publicité" : "Nouvelle publicité vidéo"}</DialogTitle>
            <DialogDescription>
              {editingAd ? "Mettez à jour le lieu, la vidéo ou son statut." : "Associez une vidéo MP4 à un lieu de la bibliothèque."}
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 pt-2">
              <FormField
                control={form.control}
                name="venueId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Lieu associé <span className="text-destructive">*</span></FormLabel>
                    <FormControl>
                      <select
                        {...field}
                        data-testid="select-ad-venue"
                        disabled={busy || venuesQuery.isLoading || venues.length === 0}
                        className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
                      >
                        <option value="">Choisir un lieu existant…</option>
                        {venues.map((venue) => (
                          <option key={venue.id} value={venue.id}>
                            {venue.name}{venue.city ? ` · ${venue.city}` : ""} {venue.status && venue.status !== "approved" ? `(${venue.status})` : ""}
                          </option>
                        ))}
                      </select>
                    </FormControl>
                    <FormMessage />
                    {venuesQuery.isError && <p data-testid="error-venue-options" className="text-xs text-destructive">{errorMessage(venuesQuery.error)}</p>}
                    {!venuesQuery.isLoading && venues.length === 0 && <p className="text-xs text-secondary">Aucun lieu disponible. Actualisez les lieux puis réessayez.</p>}
                  </FormItem>
                )}
              />

              <div className="space-y-2">
                <label className="text-sm font-medium leading-none">
                  Fichier vidéo {!editingAd && <span className="text-destructive">*</span>}
                </label>
                <input
                  ref={fileInput}
                  data-testid="input-ad-video"
                  type="file"
                  disabled={busy}
                  accept="video/mp4,.mp4"
                  className="sr-only"
                  onChange={(event) => pickFile(event.currentTarget.files?.[0])}
                />
                <button
                  type="button"
                  disabled={busy}
                  data-testid="button-choose-video"
                  onClick={() => fileInput.current?.click()}
                  className={`flex w-full items-center gap-4 rounded-lg border border-dashed px-4 py-4 text-left transition-colors ${
                    fileError ? "border-destructive/60 bg-destructive/[0.04]" : "border-border hover:border-primary/50 hover:bg-primary/[0.035]"
                  }`}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Upload className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{selectedFile?.name || (editingAd ? "Conserver la vidéo actuelle ou en choisir une nouvelle" : "Choisir un fichier MP4")}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{selectedFile ? formatSize(selectedFile.size) : "MP4 uniquement · 20 Mo maximum"}</span>
                  </span>
                  {selectedFile && <Check className="h-4 w-4 shrink-0 text-emerald-300" />}
                </button>
                {fileError && <p data-testid="error-video-file" className="text-xs font-medium text-destructive">{fileError}</p>}
                {editingAd && !selectedFile && <p className="text-[11px] text-muted-foreground">Fichier actuel : <span className="font-mono">{editingAd.videoObjectPath.split("/").pop()}</span></p>}
              </div>

              <FormField
                control={form.control}
                name="isActive"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border border-border/70 bg-background/50 px-4 py-3">
                    <div>
                      <FormLabel className="cursor-pointer">Activer à l’enregistrement</FormLabel>
                      <p className="mt-1 text-xs text-muted-foreground">La vidéo sera prête à apparaître sur la fiche du lieu.</p>
                    </div>
                    <FormControl><Switch data-testid="switch-editor-active" disabled={busy} checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                  </FormItem>
                )}
              />

              {uploadProgress !== null && (
                <div data-testid="status-video-upload" role="status" aria-live="polite" className="space-y-2 text-sm text-muted-foreground">
                  <p>{uploadProgress === 100 ? "Vidéo envoyée, attente de confirmation du serveur…" : `Transfert de la vidéo : ${uploadProgress} %`}</p>
                  <progress aria-label="Transfert de la vidéo" value={uploadProgress} max={100} className="h-2 w-full" />
                </div>
              )}
              {submitError && <div data-testid="error-submit-ad" role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/[0.08] px-3 py-2.5 text-sm text-red-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{submitError}</div>}

              <DialogFooter className="gap-2 border-t border-border/70 pt-4 sm:justify-between">
                <Button data-testid="button-cancel-ad" type="button" variant="ghost" onClick={() => uploadController.current ? uploadController.current.abort() : setEditorOpen(false)} disabled={busy && uploadProgress === null}>{uploadProgress !== null ? "Annuler le transfert" : "Annuler"}</Button>
                <Button data-testid="button-save-ad" type="submit" disabled={busy || venues.length === 0} className="min-w-40 gap-2">
                  {busy ? <><RefreshCw className="h-4 w-4 animate-spin" />{requestUpload.isPending ? "Préparation…" : uploadProgress !== null ? `Transfert ${uploadProgress} %` : "Enregistrement…"}</> : <><Check className="h-4 w-4" />{editingAd ? "Enregistrer les changements" : "Créer la publicité"}</>}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!previewAd} onOpenChange={(open) => { if (!open) setPreviewAd(null); }}>
        <DialogContent className="overflow-hidden border-border bg-card p-0 sm:max-w-3xl">
          <DialogHeader className="px-5 pt-5">
            <DialogTitle className="flex items-center gap-2"><Video className="h-4 w-4 text-primary" />Aperçu de la publicité</DialogTitle>
            <DialogDescription data-testid="text-preview-ad">{previewAd?.venueName}{previewAd?.venueCity ? ` · ${previewAd.venueCity}` : ""}</DialogDescription>
          </DialogHeader>
          {previewAd && (
            <video
              data-testid="video-preview-ad"
              src={getAdminAssetUrl(previewAd.videoObjectPath)}
              controls
              playsInline
              className="aspect-video max-h-[70vh] w-full bg-black object-contain"
            />
          )}
          <div className="flex justify-end px-5 pb-5">
            <Button data-testid="button-close-preview" variant="outline" onClick={() => setPreviewAd(null)}>Fermer</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open && !deleteAd.isPending) setDeleteTarget(null); }}>
        <DialogContent className="border-border bg-card sm:max-w-md">
          <DialogHeader>
            <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl border border-destructive/20 bg-destructive/10 text-destructive"><Trash2 className="h-5 w-5" /></div>
            <DialogTitle>Supprimer cette publicité ?</DialogTitle>
            <DialogDescription>
              La publicité vidéo de <strong className="text-foreground">{deleteTarget?.venueName}</strong> sera retirée de la bibliothèque. Cette action est définitive.
            </DialogDescription>
          </DialogHeader>
          {deleteAd.isError && <p data-testid="error-delete-ad" className="text-sm text-destructive">{errorMessage(deleteAd.error)}</p>}
          <DialogFooter>
            <Button data-testid="button-cancel-delete-ad" variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleteAd.isPending}>Annuler</Button>
            <Button data-testid="button-confirm-delete-ad" variant="destructive" onClick={confirmDelete} disabled={deleteAd.isPending} className="gap-2">
              {deleteAd.isPending ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
