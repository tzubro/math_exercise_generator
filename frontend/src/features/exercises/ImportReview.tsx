import { useState } from "react";
import { parseExerciseUpload } from "../../lib/api";
import type { ExerciseCreate } from "../../types/contracts";

interface ImportReviewProps {
  onClose: () => void;
  onAddSelected: (drafts: ExerciseCreate[]) => Promise<void>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Súbor sa nepodarilo načítať.";
}

export default function ImportReview({ onClose, onAddSelected }: ImportReviewProps) {
  const [drafts, setDrafts] = useState<ExerciseCreate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [useOllama, setUseOllama] = useState(true);

  const readFile = async (file?: File) => {
    if (!file) return;
    setLoading(true);
    setError("");
    setDrafts([]);
    setWarnings([]);
    setSelected(new Set());
    setFileName(file.name);
    try {
      const result = await parseExerciseUpload(file, useOllama);
      setDrafts(result.drafts);
      setWarnings(result.warnings);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setLoading(false);
    }
  };

  const toggle = (index: number) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const saveSelected = async () => {
    setSaving(true);
    setError("");
    try {
      await onAddSelected([...selected].sort((a, b) => a - b).map((index) => drafts[index]));
      onClose();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dialog-backdrop">
      <section aria-labelledby="import-title" aria-modal="true" className="exercise-dialog import-dialog" role="dialog">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">IMPORT ÚLOH</p>
            <h2 id="import-title">Kontrola extrahovaných úloh</h2>
          </div>
          <button aria-label="Zavrieť okno" className="icon-button" onClick={onClose} type="button">×</button>
        </div>

        <label className="form-field upload-field">
          Vyberte súbor DOCX alebo PDF
          <input
            accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={(event) => void readFile(event.target.files?.[0])}
            type="file"
          />
        </label>
        <label className="import-ai-toggle">
          <input
            checked={useOllama}
            disabled={loading}
            onChange={(event) => setUseOllama(event.target.checked)}
            type="checkbox"
          />
          <span>
            <strong>Použiť lokálnu umelú inteligenciu Ollama</strong>
            <span>Použije sa nastavený lokálny model (predvolený: qwen3.5:4b). Ak nie je dostupný, použije sa rozpoznávanie podľa číslovania.</span>
          </span>
        </label>
        <p className="subtle-message">
          Za úlohy sa považujú iba očíslované položky (napríklad „1.“ alebo „2)“). Podporované sú aj automatické číslované zoznamy v DOCX; nečíslovaný text sa ignoruje.
        </p>
        {fileName && <p className="subtle-message">{fileName}</p>}
        {loading && (
          <p className="subtle-message">
            {useOllama ? "Extrahuje sa text a triedia sa úlohy pomocou lokálneho Ollama…" : "Extrahuje sa text…"}
          </p>
        )}
        {warnings.length > 0 && (
          <ul className="import-warnings">
            {warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        )}
        {drafts.length > 0 && (
          <>
            <div className="import-review-heading">
              <span>Nájdené úlohy na kontrolu: {drafts.length}</span>
              <button
                className="text-button"
                onClick={() =>
                  setSelected(selected.size === drafts.length
                    ? new Set()
                    : new Set(drafts.map((_, index) => index)))
                }
                type="button"
              >
                {selected.size === drafts.length ? "Zrušiť výber" : "Vybrať všetko"}
              </button>
            </div>
            <p className="subtle-message">
              Importované úlohy majú predvolený vek, tému, náročnosť a počet bodov. Po uložení ich môžete upraviť v banke úloh.
            </p>
            <div className="draft-list">
              {drafts.map((draft, index) => (
                <label className={`draft-item${selected.has(index) ? " draft-item-selected" : ""}`} key={`${index}-${draft.title}`}>
                  <input
                    checked={selected.has(index)}
                    onChange={() => toggle(index)}
                    type="checkbox"
                  />
                  <span>
                    <strong>{draft.title}</strong>
                    <span>{draft.prompt}</span>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="secondary-button" disabled={saving} onClick={onClose} type="button">Zrušiť</button>
          <button
            className="primary-button"
            disabled={saving || loading || selected.size === 0}
            onClick={() => void saveSelected()}
            type="button"
          >
            {saving ? "Pridávajú sa…" : `Pridať vybrané úlohy (${selected.size})`}
          </button>
        </div>
      </section>
    </div>
  );
}
