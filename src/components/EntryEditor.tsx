import { useEffect, useState } from "react";
import type { EntryDraft, TimeEntry } from "../types";
import { CATEGORIES, REDO_REASONS, getRedoReason } from "../data/categories";
import { validateEntry } from "../lib/validation";
import { getLunchWindow } from "../lib/lunch";
import { overlaps as intervalsOverlap, toMinutes, isValidTime } from "../lib/time";
import CategoryPicker from "./CategoryPicker";
import TimeSelect from "./TimeSelect";
import EnhedPicker from "./EnhedPicker";
import SagPicker from "./SagPicker";
import EnhedsVaelger from "./EnhedsVaelger";
import { erFordelingsAktivitet, fordelingTekst } from "../lib/fordeling";
import { formatDanishDate } from "../lib/dates";

interface Props {
  mode: "new" | "edit";
  workDate: string;
  initial: EntryDraft;
  /** Valgfri hjælpetekst øverst (fx ved "Afslut og registrér tid"). */
  hint?: string;
  /** Fejl fra seneste gem-forsøg (vises i formularen, der forbliver åben). */
  error?: string | null;
  /** Dagens øvrige linjer (den der redigeres er ekskluderet) — til overlap-tjek. */
  existing: TimeEntry[];
  /** Vis "Sæt også som aktuel opgave" (default true). Skjules i leder-korrektion. */
  allowSetAsCurrent?: boolean;
  /** Leder-korrektion (edit): vis "Slet registrering". Håndterer selv bekræftelse. */
  onDelete?: () => void;
  onSave: (draft: EntryDraft, setAsCurrent: boolean) => void;
  onClose: () => void;
  /**
   * Medarbejderen retter sin egen registrering: kun start, slut, aktivitet, note og — ved
   * Trucking — enheder kan ændres (sag, enhed og omgøring vises som tekst). Ingen automatisk
   * frokost-opdeling.
   */
  medarbejder?: boolean;
  /**
   * Lederens rettelse: vis "Dato", så registreringen kan flyttes til en anden dag. `hentDag` giver
   * medarbejderens registreringer den valgte dag (til overlap-tjek). Udeladt = datoen kan ikke ændres.
   */
  datoFlyt?: { hentDag: (dato: string) => Promise<TimeEntry[]> };
}

const emptyDraft = (): EntryDraft => ({
  fordelteEnheder: [],
  startTime: "07:30",
  endTime: "08:00",
  categoryId: CATEGORIES[0].id,
  subcategoryId: CATEGORIES[0].subcategories[0]?.id ?? null,
  customer: "",
  sagId: null,
  sagSmuNummer: null,
  enhedId: null,
  enhedVisning: null,
  note: "",
  isRedo: false,
  redoReason: null,
  redoNote: "",
});

export { emptyDraft };

export default function EntryEditor({
  mode,
  workDate,
  initial,
  hint,
  error,
  existing,
  allowSetAsCurrent = true,
  onDelete,
  onSave,
  onClose,
  medarbejder = false,
  datoFlyt,
}: Props) {
  const [draft, setDraft] = useState<EntryDraft>(initial);
  const [touched, setTouched] = useState(false);
  const [setAsCurrent, setSetAsCurrent] = useState(false);
  // Flyt til anden dato (kun lederens rettelse): måldagens registreringer bruges til overlap-tjekket.
  const [dato, setDato] = useState(workDate);
  const flyttes = !!datoFlyt && dato !== workDate;
  const [maalDag, setMaalDag] = useState<TimeEntry[] | null>(null);
  const [maalFejl, setMaalFejl] = useState<string | null>(null);
  useEffect(() => {
    if (!datoFlyt || dato === workDate) {
      setMaalDag(null);
      setMaalFejl(null);
      return;
    }
    let aktiv = true;
    setMaalDag(null);
    setMaalFejl(null);
    datoFlyt
      .hentDag(dato)
      .then((rows) => aktiv && setMaalDag(rows))
      .catch(() => aktiv && setMaalFejl("Kunne ikke hente registreringerne den dag. Prøv igen."));
    return () => {
      aktiv = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dato, workDate]);
  const sammenlign = flyttes ? maalDag ?? [] : existing;
  const gyldigDato = /^\d{4}-\d{2}-\d{2}$/.test(dato);

  const v = validateEntry(draft.startTime, draft.endTime, draft.categoryId, sammenlign);
  const canSave = v.errors.length === 0 && gyldigDato && (!flyttes || (maalDag !== null && !maalFejl));
  const trucking = erFordelingsAktivitet(draft.subcategoryId);
  const varighed =
    isValidTime(draft.startTime) && isValidTime(draft.endTime) ? toMinutes(draft.endTime) - toMinutes(draft.startTime) : 0;

  // Rammer registreringen den FORESLÅEDE frokost? (håndteres automatisk ved gem)
  const lunch = getLunchWindow(gyldigDato ? dato : workDate);
  // B-01 (Manus Test B): et tømt/ufærdigt tidsfelt må ikke vælte siden — kun gyldige tider
  // sammenlignes; validateEntry viser selv fejlteksten.
  const hitsLunch =
    !!lunch &&
    isValidTime(draft.startTime) &&
    isValidTime(draft.endTime) &&
    intervalsOverlap(
      { start: toMinutes(draft.startTime), end: toMinutes(draft.endTime) },
      { start: toMinutes(lunch.startTime), end: toMinutes(lunch.endTime) }
    );

  function set<K extends keyof EntryDraft>(key: K, value: EntryDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  function handleSave() {
    setTouched(true);
    if (!canSave) return;
    onSave(flyttes ? { ...draft, workDate: dato } : draft, setAsCurrent);
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="sheet" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          {mode === "new" ? "Ny registrering" : "Rediger registrering"}
        </div>

        <div className="sheet-body">
          {hint && <div className="msg info">{hint}</div>}
          {error && <div className="msg error">{error}</div>}
          {touched && v.errors.length > 0 && (
            <div className="msg error">
              {v.errors.map((e) => (
                <div key={e}>{e}</div>
              ))}
            </div>
          )}
          {v.warnings.length > 0 && (
            <div className="msg warn">
              {v.warnings.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>
          )}

          {datoFlyt && (
            <div className="field">
              <label>Dato</label>
              <input
                className="smu-input"
                type="date"
                value={dato}
                max="2099-12-31"
                onChange={(e) => setDato(e.target.value)}
              />
              {flyttes && gyldigDato && (
                <div className="sag-hint">
                  Flyttes fra {formatDanishDate(workDate)} til <strong>{formatDanishDate(dato)}</strong> — sag, enheder og note følger med.
                  {maalDag === null && !maalFejl && " Henter dagen…"}
                </div>
              )}
              {maalFejl && <div className="msg error">{maalFejl}</div>}
            </div>
          )}

          <div className="row-2">
            <div className="field">
              <label>Start</label>
              <TimeSelect value={draft.startTime} onChange={(v) => set("startTime", v)} />
            </div>
            <div className="field">
              <label>Slut</label>
              <TimeSelect value={draft.endTime} onChange={(v) => set("endTime", v)} />
            </div>
          </div>

          {!medarbejder && hitsLunch && lunch && (
            <div className="msg info">
              Foreslået frokost {lunch.startTime}–{lunch.endTime} håndteres automatisk,
              når du gemmer.
            </div>
          )}

          <div className="field">
            <CategoryPicker
              categoryId={draft.categoryId}
              subcategoryId={draft.subcategoryId}
              onChange={(cat, sub) =>
                setDraft((d) => ({
                  ...d,
                  categoryId: cat,
                  subcategoryId: sub,
                  // Enheder hører kun til Trucking (databasen afviser andet).
                  fordelteEnheder: erFordelingsAktivitet(sub) ? d.fordelteEnheder : [],
                }))
              }
            />
          </div>

          {/* Trucking V1: flere enheder fra pladsen; tiden fordeles automatisk (ingen tid pr. enhed). */}
          {trucking && (
            <>
              <EnhedsVaelger
                valgte={draft.fordelteEnheder}
                minutter={varighed > 0 ? varighed : null}
                onChange={(next) =>
                  setDraft((d) => ({ ...d, fordelteEnheder: next, ...(next.length ? { enhedId: null, enhedVisning: null } : {}) }))
                }
              />
              {varighed > 0 && draft.fordelteEnheder.length > 0 && (
                <div className="ev-fordeling">
                  {varighed} min i alt · {fordelingTekst(varighed, draft.fordelteEnheder)}
                </div>
              )}
            </>
          )}

          {medarbejder && (draft.sagSmuNummer || draft.customer || (draft.enhedVisning && !draft.fordelteEnheder.length) || draft.isRedo) && (
            <div className="ds-field-hint" style={{ marginBottom: 10 }}>
              {[
                draft.sagSmuNummer || draft.customer,
                draft.fordelteEnheder.length ? null : draft.enhedVisning,
                draft.isRedo ? `Omgøring: ${getRedoReason(draft.redoReason)?.name ?? "årsag ukendt"}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          )}

          {/* Ordre / SMU-sag: samme sagsvælger som medarbejderens flow (OS-ejet tid_sag_search).
              Valgt sag giver rigtig sag_id (tæller i Sag-overblik og OS' tidsforbrug); fri tekst
              (fx ordrenummer) er stadig muligt. Skift af sag nulstiller enheden. */}
          {!medarbejder && (!trucking || draft.sagId || draft.customer) && (
            <div className="field">
              <SagPicker
                label="Ordre / SMU-sag"
                customer={draft.customer}
                sagId={draft.sagId}
                sagSmuNummer={draft.sagSmuNummer}
                onChange={(n) =>
                  setDraft((d) => ({
                    ...d,
                    customer: n.customer,
                    sagId: n.sagId,
                    sagSmuNummer: n.sagSmuNummer,
                    ...(n.sagId !== d.sagId ? { enhedId: null, enhedVisning: null } : {}),
                  }))
                }
              />
            </div>
          )}

          {/* Enhed (TR-088): kun når registreringen er knyttet til en SMU-sag. */}
          {!medarbejder && draft.fordelteEnheder.length === 0 && (
          <EnhedPicker
            sagId={draft.sagId}
            categoryId={draft.categoryId}
            enhedId={draft.enhedId}
            enhedVisning={draft.enhedVisning}
            onChange={(n) => setDraft((d) => ({ ...d, enhedId: n.enhedId, enhedVisning: n.enhedVisning }))}
          />
          )}

          <div className="field">
            <label>Note</label>
            <textarea
              className="smu-input"
              placeholder="Valgfri note…"
              value={draft.note}
              onChange={(e) => set("note", e.target.value)}
            />
          </div>

          {!medarbejder && (
          <div className="field toggle">
            <input
              id="redo"
              type="checkbox"
              checked={draft.isRedo}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  isRedo: e.target.checked,
                  // Sæt en default-årsag ved markering; ryd ved fravalg.
                  redoReason: e.target.checked ? d.redoReason ?? REDO_REASONS[0].id : null,
                  redoNote: e.target.checked ? d.redoNote : "",
                }))
              }
            />
            <label htmlFor="redo" style={{ margin: 0 }}>
              Omgøring (arbejde der skal laves om)
            </label>
          </div>
          )}

          {!medarbejder && draft.isRedo && (
            <div className="redo-panel">
              <div className="field">
                <label>Omgøring årsag</label>
                <select
                  className="smu-input"
                  value={draft.redoReason ?? REDO_REASONS[0].id}
                  onChange={(e) => set("redoReason", e.target.value)}
                >
                  {REDO_REASONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Omgøring note</label>
                <textarea
                  className="smu-input"
                  placeholder="Beskriv omgøringen (intern opfølgning)…"
                  value={draft.redoNote}
                  onChange={(e) => set("redoNote", e.target.value)}
                />
              </div>
            </div>
          )}

          {/* Sæt også denne kategori/kunde som "Aktuel opgave" (status — ikke tidsregistrering) */}
          {allowSetAsCurrent && (
            <div className="field toggle" style={{ marginTop: 4 }}>
              <input
                id="set-current"
                type="checkbox"
                checked={setAsCurrent}
                onChange={(e) => setSetAsCurrent(e.target.checked)}
              />
              <label htmlFor="set-current" style={{ margin: 0 }}>
                Sæt også som aktuel opgave
              </label>
            </div>
          )}
        </div>

        {/* Sticky footer — Gem altid synlig, også ved lange formularer/små skærme */}
        <div className="sheet-footer">
          {mode === "edit" && onDelete && (
            <button
              className="smu-btn-ghost sheet-delete"
              onClick={onDelete}
              style={{ flex: "0 0 auto" }}
            >
              Slet
            </button>
          )}
          <button className="smu-btn-secondary" onClick={onClose} style={{ flex: "0 0 auto" }}>
            Annuller
          </button>
          <button
            className="smu-btn-primary"
            onClick={handleSave}
            disabled={touched && !canSave}
          >
            Gem
          </button>
        </div>
      </div>
    </div>
  );
}
