import { useCallback, useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import {
  erIgang,
  hentEgneSagBilleder,
  kanSendeSagBillede,
  sendSagBillede,
  statusVisning,
  type SagBilledUpload,
} from "../lib/sagBillede";

const POLL_MS = 15_000; // NAS-agenten kører hvert minut
const VIS_ANTAL = 5;

/**
 * Kamera-knap på den aktive opgave: foto af tegning med håndskrevne mål -> sagsmappen på NAS.
 * Vises kun, når opgaven er koblet til en SMU-sag. Viser status pr. billede (afventer / gemt / fejl)
 * for montørens egne afsendelser til sagen det seneste døgn.
 */
export default function SagBilledeKnap({ sagId, smuNummer }: { sagId: string; smuNummer: string | null }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<SagBilledUpload[]>([]);
  const [sender, setSender] = useState(false);
  const [fejl, setFejl] = useState<string | null>(null);
  const aktiv = kanSendeSagBillede();

  const opdater = useCallback(async () => {
    try {
      setUploads(await hentEgneSagBilleder(sagId));
    } catch {
      /* status-hentning er best effort; næste poll prøver igen */
    }
  }, [sagId]);

  useEffect(() => {
    if (!aktiv) return;
    setUploads([]);
    void opdater();
  }, [aktiv, opdater]);

  const venter = uploads.some((u) => erIgang(u));
  useEffect(() => {
    if (!aktiv || !venter) return;
    const t = window.setInterval(() => void opdater(), POLL_MS);
    return () => window.clearInterval(t);
  }, [aktiv, venter, opdater]);

  if (!aktiv) return null;

  async function onValgt(e: React.ChangeEvent<HTMLInputElement>) {
    const filer = Array.from(e.target.files ?? []);
    e.target.value = ""; // samme fil kan vælges igen
    if (!filer.length) return;
    setSender(true);
    setFejl(null);
    try {
      for (const f of filer) await sendSagBillede(sagId, f);
    } catch (err) {
      setFejl(err instanceof Error ? err.message : "Billedet kunne ikke sendes");
    } finally {
      setSender(false);
      await opdater();
    }
  }

  return (
    <div className="ds-sagbillede">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        onChange={onValgt}
      />
      <button className="smu-btn-secondary" onClick={() => inputRef.current?.click()} disabled={sender}>
        <Camera size={15} /> {sender ? "Sender …" : "Foto af tegning til sagsmappen"}
      </button>
      {fejl && <div className="msg error ds-sagbillede-msg">{fejl}</div>}
      {uploads.length > 0 && (
        <ul className="ds-sagbillede-liste" aria-label={`Billeder sendt til ${smuNummer ?? "sagen"}`}>
          {uploads.slice(0, VIS_ANTAL).map((u) => {
            const v = statusVisning(u);
            return (
              <li key={u.id} className={`msg ${v.tone} ds-sagbillede-msg`}>
                {v.tekst}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
