import { useEffect, useMemo, useState } from "react";
import {
  createTest,
  exportTest,
  exerciseImageUrl,
  getExercises,
} from "../../lib/api";
import { formatSlovakCount } from "../../lib/format";
import type { Exercise, Test } from "../../types/contracts";

type ExportFormat = "docx" | "pdf";

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : "Nastala neočakávaná chyba.";
}

export default function TestBuilder() {
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [savedTest, setSavedTest] = useState<Test | null>(null);
  const [includeSolutions, setIncludeSolutions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    getExercises({}, controller.signal)
      .then(setExercises)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setLoadError(messageFrom(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const filteredExercises = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return exercises;
    return exercises.filter((exercise) =>
      [
        exercise.title,
        exercise.prompt,
        exercise.topic,
        ...exercise.tags,
        ...exercise.options,
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query),
    );
  }, [exercises, search]);

  const selectedExercises = useMemo(() => {
    const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
    return selectedIds.flatMap((id) => {
      const exercise = byId.get(id);
      return exercise ? [exercise] : [];
    });
  }, [exercises, selectedIds]);
  const totalPoints = selectedExercises.reduce(
    (total, exercise) => total + exercise.points,
    0,
  );

  const toggleExercise = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((selectedId) => selectedId !== id)
        : [...current, id],
    );
    setSavedTest(null);
    setError("");
  };

  const moveExercise = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= selectedIds.length) return;
    setSelectedIds((current) => {
      const reordered = [...current];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
    setSavedTest(null);
  };

  const saveTest = async () => {
    setSaving(true);
    setError("");
    try {
      const test = await createTest({
        title: title.trim(),
        exercise_ids: selectedIds,
      });
      setSavedTest(test);
    } catch (reason) {
      setError(messageFrom(reason));
    } finally {
      setSaving(false);
    }
  };

  const download = async (format: ExportFormat) => {
    if (!savedTest) return;
    setExporting(format);
    setError("");
    try {
      await exportTest(savedTest.id, format, includeSolutions);
    } catch (reason) {
      setError(messageFrom(reason));
    } finally {
      setExporting(null);
    }
  };

  return (
    <section className="test-builder">
      <div className="page-heading">
        <div>
          <p className="eyebrow">TVORBA TESTU</p>
          <h1>Vytvoriť test</h1>
          <p className="page-description">
            Vyberte úlohy, usporiadajte ich a uložte test pripravený na tlač.
          </p>
        </div>
      </div>

      <div className="test-title-panel">
        <label className="form-field">
          Názov testu
          <input
            maxLength={200}
            onChange={(event) => {
              setTitle(event.target.value);
              setSavedTest(null);
            }}
            placeholder="napr. Precvičovanie zlomkov"
            value={title}
          />
        </label>
      </div>

      {error && <div className="alert" role="alert">{error}</div>}
      {loadError && <div className="alert" role="alert">{loadError}</div>}

      {savedTest && (
        <div className="saved-test-panel">
          <div>
            <strong>Test bol uložený.</strong>
            <span> Stiahnite verziu pre žiakov alebo priložte kľúč správnych odpovedí.</span>
          </div>
          <label className="solution-toggle">
            <input
              checked={includeSolutions}
              onChange={(event) => setIncludeSolutions(event.target.checked)}
              type="checkbox"
            />
            Priložiť kľúč správnych odpovedí
          </label>
          <div className="export-actions">
            <button
              className="secondary-button"
              disabled={exporting !== null}
              onClick={() => void download("docx")}
              type="button"
            >
              {exporting === "docx" ? "Pripravuje sa…" : "Stiahnuť DOCX"}
            </button>
            <button
              className="primary-button"
              disabled={exporting !== null}
              onClick={() => void download("pdf")}
              type="button"
            >
              {exporting === "pdf" ? "Pripravuje sa…" : "Stiahnuť PDF"}
            </button>
          </div>
        </div>
      )}

      <div className="test-workspace">
        <section className="exercise-picker">
          <div className="section-heading">
            <div>
              <h2>Banka úloh</h2>
              <p>Dostupné: {formatSlovakCount(filteredExercises.length, ["úloha", "úlohy", "úloh"])}</p>
            </div>
            <label className="picker-search">
              <span className="visually-hidden">Hľadať dostupné úlohy</span>
              <input
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Hľadať"
                type="search"
                value={search}
              />
            </label>
          </div>
          {loading && <p className="subtle-message">Načítavajú sa úlohy…</p>}
          {!loading && !loadError && exercises.length === 0 && (
            <p className="subtle-message">Pred vytvorením testu pridajte úlohy do banky.</p>
          )}
          {!loading && exercises.length > 0 && filteredExercises.length === 0 && (
            <p className="subtle-message">Hľadaným výrazom nevyhovuje žiadna úloha.</p>
          )}
          <div className="picker-list">
            {filteredExercises.map((exercise) => {
              const checked = selectedIds.includes(exercise.id);
              return (
                <label className={`picker-card${checked ? " picker-card-selected" : ""}`} key={exercise.id}>
                  <input
                    checked={checked}
                    onChange={() => toggleExercise(exercise.id)}
                    type="checkbox"
                  />
                  <span className="picker-card-content">
                    <strong>{exercise.title}</strong>
                    <span>{exercise.topic} · Vek {exercise.age_min}–{exercise.age_max}</span>
                    {exercise.exercise_type === "multiple_choice" && (
                      <span>Výber odpovede · {formatSlovakCount(exercise.options.length, ["možnosť", "možnosti", "možností"])}</span>
                    )}
                    <span className="picker-prompt">{exercise.prompt}</span>
                  </span>
                  {exercise.image_id && (
                    <img
                      alt=""
                      className="picker-image"
                      loading="lazy"
                      src={exerciseImageUrl(exercise.image_id)}
                    />
                  )}
                  <span className="picker-points">{exercise.points} b.</span>
                </label>
              );
            })}
          </div>
        </section>

        <aside className="test-preview">
          <div className="section-heading">
            <div>
              <h2>Poradie úloh v teste</h2>
              <p>Vybrané: {formatSlovakCount(selectedExercises.length, ["úloha", "úlohy", "úloh"])} · spolu {formatSlovakCount(totalPoints, ["bod", "body", "bodov"])}</p>
            </div>
          </div>
          {selectedExercises.length === 0 ? (
            <div className="selection-empty">
              <span aria-hidden="true">☷</span>
              <p>Vyberte úlohy, ktoré chcete zaradiť do testu.</p>
            </div>
          ) : (
            <ol className="selected-list">
              {selectedExercises.map((exercise, index) => (
                <li className="selected-item" key={exercise.id}>
                  <span className="selected-number">{index + 1}</span>
                  <span className="selected-title">{exercise.title}</span>
                  <span className="reorder-actions">
                    <button
                      aria-label={`Presunúť úlohu ${exercise.title} vyššie`}
                      disabled={index === 0}
                      onClick={() => moveExercise(index, -1)}
                      type="button"
                    >↑</button>
                    <button
                      aria-label={`Presunúť úlohu ${exercise.title} nižšie`}
                      disabled={index === selectedExercises.length - 1}
                      onClick={() => moveExercise(index, 1)}
                      type="button"
                    >↓</button>
                  </span>
                  <button
                    aria-label={`Odstrániť úlohu ${exercise.title}`}
                    className="remove-selected"
                    onClick={() => toggleExercise(exercise.id)}
                    type="button"
                  >×</button>
                </li>
              ))}
            </ol>
          )}
          <button
            className="primary-button save-test-button"
            disabled={saving || !title.trim() || selectedIds.length === 0}
            onClick={() => void saveTest()}
            type="button"
          >
            {saving ? "Ukladá sa test…" : savedTest ? "Uložiť zmeny testu" : "Uložiť test"}
          </button>
        </aside>
      </div>
    </section>
  );
}
