import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { kanSendeSagBillede, sendSagBillede } from "../lib/sagBillede";

type Status =
  | { type: "idle" }
  | { type: "sender"; antal: number }
  | { type: "ok"; filnavne: string[] }
  | { type: "fejl"; besked: string; filnavne: string[] };

/**
 * Kamera-knap på den aktive opgave: foto af tegning med håndskrevne mål -> sagsmappen på NAS.
 * Vises kun, når opgaven er koblet til en SMU-sag.
 */
export default function SagBilledeKnap({ sagId, smuNummer }: { sagId: string; smuNummer: string | null }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>({ type: "idle" });

  if (!kanSendeSagBillede()) return null;

  async function onValgt(e: React.ChangeEvent<HTMLInputElement>) {
    const filer = Array.from(e.target.files ?? []);
    e.target.value = ""; // samme fil kan vælges igen
    if (!filer.length) return;
    setStatus({ type: "sender", antal: filer.length });
    const sendt: string[] = [];
    for (const f of filer) {
      try {
        sendt.push(await sendSagBillede(sagId, f));
      } catch (err) {
        setStatus({
          type: "fejl",
          besked: err instanceof Error ? err.message : "Billedet kunne ikke sendes",
          filnavne: sendt,
        });
        return;
      }
    }
    setStatus({ type: "ok", filnavne: sendt });
  }

  const sender = status.type === "sender";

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
      {status.type === "ok" && (
        <div className="msg info ds-sagbillede-msg">
          Sendt til {smuNummer ?? "sagen"}: {status.filnavne.join(", ")}. Ligger i sagsmappen om ca. et minut.
        </div>
      )}
      {status.type === "fejl" && (
        <div className="msg error ds-sagbillede-msg">
          {status.filnavne.length > 0 && <>Sendt: {status.filnavne.join(", ")}. </>}
          {status.besked}
        </div>
      )}
    </div>
  );
}
