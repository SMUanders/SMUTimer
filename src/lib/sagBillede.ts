import { getSupabaseClient } from "./supabaseClient";

// Foto af en tegning (fx med montørens håndskrevne mål) direkte til sagens NAS-mappe.
// Tid ejer kun knappen. Kontrakten ejes af SMU OS (migration 20261207120000):
//   1. tid_sag_billede_start  -> server giver filnavn (SMU-nr_alias_NN) + privat staging-sti
//   2. upload til bucket `sag-billeder` (RLS: kun egen ventende sti)
//   3. tid_sag_billede_afslut -> status `afventer`; Synology-agenten lægger filen i sagsmappen
// Montøren får ingen OS-adgang og kan ikke se andre sagsfiler.

const TILLADTE = ["jpg", "png", "webp", "heic", "heif"] as const;
export type BilledExt = (typeof TILLADTE)[number];

const MAKS_BYTES = 25 * 1024 * 1024; // = bucket-grænsen

/** Filtypen ud fra MIME-type, ellers filnavnet. null = ikke et tilladt billede. */
export function billedExt(file: { type?: string; name?: string }): BilledExt | null {
  const mime = (file.type ?? "").toLowerCase();
  const fraMime: Record<string, BilledExt> = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
  };
  if (fraMime[mime]) return fraMime[mime];
  const m = /\.([a-z0-9]+)$/i.exec(file.name ?? "");
  if (!m) return null;
  const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
  return (TILLADTE as readonly string[]).includes(ext) ? (ext as BilledExt) : null;
}

function contentType(ext: BilledExt): string {
  return ext === "jpg" ? "image/jpeg" : `image/${ext}`;
}

/** Kan funktionen bruges i dette miljø (Supabase konfigureret)? */
export function kanSendeSagBillede(): boolean {
  return getSupabaseClient() !== null;
}

/**
 * Sender ét billede til sagen. Returnerer filnavnet, det får i sagsmappen.
 * Kaster en dansk fejlbesked, der kan vises direkte.
 */
export async function sendSagBillede(sagId: string, file: File): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Billeder kan kun sendes i den rigtige Tid-app");
  const ext = billedExt(file);
  if (!ext) throw new Error("Kun billeder (JPG, PNG, WEBP, HEIC) kan sendes");
  if (file.size > MAKS_BYTES) throw new Error("Billedet er større end 25 MB");
  if (file.size === 0) throw new Error("Billedet er tomt");

  const { data, error } = await client.rpc("tid_sag_billede_start", { p_sag_id: sagId, p_ext: ext });
  if (error) {
    if (error.code === "42501") throw new Error("Du har ikke adgang til at sende billeder");
    if (error.code === "P0002") throw new Error("Sagen findes ikke");
    throw new Error("Kunne ikke starte afsendelsen");
  }
  const rk = (Array.isArray(data) ? data[0] : data) as
    | { id: string; storage_path: string; filnavn: string }
    | undefined;
  if (!rk) throw new Error("Kunne ikke starte afsendelsen");

  const { error: upErr } = await client.storage
    .from("sag-billeder")
    .upload(rk.storage_path, file, { contentType: contentType(ext), upsert: false });
  if (upErr) {
    // Markér rækken som fejlet, så den ikke hænger som `uploader`. Fejl her ignoreres bevidst:
    // den oprindelige fejl er den, montøren skal se.
    await client.rpc("tid_sag_billede_afslut", { p_id: rk.id, p_fejl: upErr.message || "upload fejlede" });
    throw new Error("Billedet kunne ikke uploades. Prøv igen.");
  }

  const { error: afErr } = await client.rpc("tid_sag_billede_afslut", { p_id: rk.id });
  if (afErr) throw new Error("Billedet blev uploadet, men kunne ikke afsluttes. Prøv igen.");
  return rk.filnavn;
}
