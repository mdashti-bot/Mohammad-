import {
  addDays,
  comparePeriods,
  resources,
  todayInKuwait,
  weeklyAverages,
  weekStart,
  type Measurement,
  type Period,
} from '@fitness/shared';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { api, type FailureCode } from '../api.ts';
import { readNumbers } from '../form.ts';
import type { Messages } from '../i18n.ts';
import { Choice, Dialog, ErrorMessage, failureCode, Field, useApp, useTask } from '../ui.tsx';
import { withRow } from '../workouts/shared.tsx';
import { TimeChart } from './charts.tsx';
import { photoAddress, photoBlob, UnreadablePhoto, uploadPhoto } from './photos.ts';

const KINDS = [
  { key: 'waistCm', label: 'waist', unit: 'cm', min: 20, max: 300 },
  { key: 'chestCm', label: 'chest', unit: 'cm', min: 20, max: 300 },
  { key: 'armCm', label: 'arm', unit: 'cm', min: 10, max: 100 },
  { key: 'thighCm', label: 'thigh', unit: 'cm', min: 10, max: 150 },
  { key: 'bodyFat', label: 'bodyFat', unit: 'percent', min: 1, max: 80 },
] as const;
type Key = 'weightKg' | (typeof KINDS)[number]['key'];

const METHODS = resources.measurements.fields.bodyFatMethod.options;
const WEIGHT = { weightKg: { min: 20, max: 400 } };

/** Every reading of one kind, oldest first. */
const readings = (rows: Measurement[], key: Key) =>
  rows
    .flatMap((row) => (row.date && row[key] !== null ? [{ date: row.date, value: row[key] }] : []))
    .sort((a, b) => a.date.localeCompare(b.date));

export function DateField({ value, onChange }: { value: string; onChange: (date: string) => void }) {
  const { t } = useApp();
  return (
    <label className="field">
      {t.dateLabel}
      <input
        type="date"
        max={todayInKuwait()}
        value={value}
        onChange={(event) => event.target.value && onChange(event.target.value)}
      />
    </label>
  );
}

function WeightForm({ onSaved }: { onSaved: (row: Measurement) => void }) {
  const { t } = useApp();
  const { busy, error, run } = useTask();
  const [date, setDate] = useState(todayInKuwait);
  const [weightKg, setWeight] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const { values, errors, valid } = readNumbers(t, { weightKg }, WEIGHT);
  function submit(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (!valid) return;
    void run(async () => {
      onSaved(await api<Measurement>('/body', 'POST', { date, ...values }));
      setWeight('');
      setShowErrors(false);
    });
  }
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="grid-2">
        <Field
          label={t.weight}
          suffix={t.kg}
          numeric
          value={weightKg}
          onChange={setWeight}
          error={showErrors ? errors.weightKg : undefined}
        />
        <DateField value={date} onChange={setDate} />
      </div>
      <ErrorMessage code={error} />
      <button type="submit" className="primary" disabled={busy}>
        {busy ? t.saving : t.saveWeight}
      </button>
    </form>
  );
}

function MeasurementsForm({ onSaved, onClose }: { onSaved: (row: Measurement) => void; onClose: () => void }) {
  const { t } = useApp();
  const { busy, error, run } = useTask();
  const [date, setDate] = useState(todayInKuwait);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [method, setMethod] = useState('');
  const rules = Object.fromEntries(KINDS.map(({ key, min, max }) => [key, { min, max, optional: true }]));
  const filled = Object.fromEntries(KINDS.map(({ key }) => [key, inputs[key] ?? '']));
  const { values, errors, valid } = readNumbers(t, filled, rules);
  const given = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));
  const empty = Object.keys(given).length === 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || empty) return;
    void run(async () => {
      const bodyFatMethod = given.bodyFat !== undefined && method ? { bodyFatMethod: method } : {};
      onSaved(await api<Measurement>('/body', 'POST', { date, ...given, ...bodyFatMethod }));
      onClose();
    });
  }
  return (
    <Dialog title={t.addMeasurements} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        <p className="muted">{t.onlyWhatYouMeasured}</p>
        <DateField value={date} onChange={setDate} />
        <div className="grid-2">
          {KINDS.map(({ key, label, unit }) => (
            <Field
              key={key}
              label={t[label]}
              suffix={t[unit]}
              numeric
              value={inputs[key] ?? ''}
              onChange={(value) => setInputs({ ...inputs, [key]: value })}
              error={errors[key]}
            />
          ))}
          <Choice
            label={t.method}
            value={method}
            options={[
              { value: '', label: '–' },
              ...METHODS.map((value) => ({ value, label: t[value as keyof Messages] ?? value })),
            ]}
            onChange={setMethod}
          />
        </div>
        <ErrorMessage code={error} />
        <button type="submit" className="primary" disabled={busy || empty}>
          {busy ? t.saving : t.save}
        </button>
      </form>
    </Dialog>
  );
}

function Photo({
  row,
  name,
  onChanged,
}: {
  row: Measurement;
  name: string;
  onChanged: (row: Measurement) => void;
}) {
  const { t, date } = useApp();
  const { busy, error, run } = useTask();
  const [source, setSource] = useState<string>();
  const [loadError, setLoadError] = useState<FailureCode>();
  const [confirming, setConfirming] = useState(false);
  const view = /-(front|side|back)-/.exec(name)?.[1];
  const viewText = view === 'back' ? t.back_ : view === 'front' || view === 'side' ? t[view] : '';

  useEffect(() => {
    let url: string | undefined;
    let current = true;
    photoBlob(row.id, name).then(
      (blob) => {
        if (!current) return;
        url = URL.createObjectURL(blob);
        setSource(url);
      },
      (failure) => current && setLoadError(failureCode(failure)),
    );
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [row.id, name]);

  const text = `${viewText} · ${row.date ? date(row.date) : ''}`;
  return (
    <figure>
      {source ? (
        <img src={source} alt={text} />
      ) : (
        <div className="photo-space">{loadError ? <ErrorMessage code={loadError} /> : t.loading}</div>
      )}
      <ErrorMessage code={error} />
      <figcaption>
        <span>{text}</span>
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => {
            if (!confirming) return setConfirming(true);
            void run(async () => onChanged(await api<Measurement>(photoAddress(row.id, name), 'DELETE')));
          }}
        >
          {confirming ? t.confirmDelete : t.deletePhoto}
        </button>
      </figcaption>
    </figure>
  );
}

function Photos({ rows, onChanged }: { rows: Measurement[]; onChanged: (row: Measurement) => void }) {
  const { t, number } = useApp();
  const { busy, error, run } = useTask();
  const [shown, setShown] = useState(false);
  const [date, setDate] = useState(todayInKuwait);
  const [view, setView] = useState('front');
  const [unreadable, setUnreadable] = useState(false);
  const all = [...rows]
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .flatMap((row) => row.photos.map((name) => ({ row, name })));

  function add(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUnreadable(false);
    void run(async () => {
      try {
        onChanged(await uploadPhoto(file, date, view));
        setShown(true);
      } catch (problem) {
        if (!(problem instanceof UnreadablePhoto)) throw problem;
        setUnreadable(true);
      }
    });
  }
  return (
    <section className="card">
      <div className="row">
        <h2>{t.photos}</h2>
        {all.length > 0 && (
          <button type="button" onClick={() => setShown(!shown)}>
            {shown ? t.hidePhotos : `${t.showPhotos} (${number(all.length)})`}
          </button>
        )}
      </div>
      <p className="muted small">{t.photosNote}</p>
      {all.length === 0 && <p className="muted">{t.noPhotos}</p>}
      {shown && (
        <div className="photos">
          {all.map(({ row, name }) => (
            <Photo key={name} row={row} name={name} onChanged={onChanged} />
          ))}
        </div>
      )}
      <div className="grid-2">
        <DateField value={date} onChange={setDate} />
        <Choice
          label={t.view}
          value={view}
          options={[
            { value: 'front', label: t.front },
            { value: 'side', label: t.side },
            { value: 'back', label: t.back_ },
          ]}
          onChange={setView}
        />
      </div>
      <ErrorMessage code={error} />
      {unreadable && (
        <p className="error" role="alert">
          {t.badPhoto}
        </p>
      )}
      <label className="button" data-busy={busy || undefined}>
        {busy ? t.uploading : t.addPhoto}
        <input type="file" accept="image/*" disabled={busy} onChange={add} />
      </label>
    </section>
  );
}

export function Body({ period }: { period: Period }) {
  const { t, number, date, shortDate } = useApp();
  const { error, run } = useTask();
  const [rows, setRows] = useState<Measurement[]>();
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<(typeof KINDS)[number]['key']>('waistCm');
  const load = () => void run(async () => setRows(await api<Measurement[]>('/body')));
  useEffect(load, []);

  if (!rows) {
    return error ? <ErrorMessage code={error} onRetry={load} /> : <p role="status">{t.loading}</p>;
  }
  const { current } = comparePeriods(period, todayInKuwait());
  const inRange = ({ date: day }: { date: string }) => day >= current.from && day <= current.to;
  const save = (row: Measurement) => setRows((shown) => withRow(shown ?? [], row));

  const allWeights = readings(rows, 'weightKg');
  const weights = allWeights.filter(inRange);
  const averages = weeklyAverages(weights);
  const latestAverage = weeklyAverages(allWeights).at(-1);
  const change = averages.length > 1 ? averages.at(-1)!.value - averages[0]!.value : null;
  const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${number(Math.abs(value), 1)}`;

  const chosen = KINDS.find(({ key }) => key === kind)!;
  const chosenReadings = readings(rows, kind).filter(inRange);
  const latest = KINDS.map((item) => ({ ...item, last: readings(rows, item.key).at(-1) }));
  return (
    <div className="columns">
      <section className="card">
        <h2>{t.bodyWeight}</h2>
        {latestAverage ? (
          <>
            <p className="hero">
              {number(latestAverage.value, 1)} <span>{t.kg}</span>
            </p>
            <p className="muted">
              {t.weeklyAverage}
              {change !== null && (
                <>
                  {' · '}
                  {t.change}: <bdi dir="ltr">{signed(change)}</bdi> {t.kg}
                </>
              )}
            </p>
          </>
        ) : (
          <p className="muted">{t.noWeight}</p>
        )}
        {weights.length > 0 && (
          <TimeChart
            label={t.bodyWeight}
            lineLabel={t.weeklyAverage}
            // Drawn in the middle of the week it averages, so the line runs through its dots.
            line={averages.map(({ week, value }) => {
              const middle = addDays(week, 3);
              return { date: middle < current.to ? middle : current.to, value };
            })}
            dotsLabel={t.eachWeighing}
            dots={weights}
            range={current}
            unit={t.kg}
            lineDate={(day) => t.weekOf.replace('{date}', shortDate(weekStart(day)))}
          />
        )}
        <WeightForm onSaved={save} />
      </section>
      <div className="stack">
        <section className="card">
          <div className="row">
            <h2>{t.measurements}</h2>
            <button type="button" onClick={() => setAdding(true)}>
              {t.addMeasurements}
            </button>
          </div>
          {latest.every(({ last }) => !last) ? (
            <p className="muted">{t.noMeasurements}</p>
          ) : (
            <>
              <dl className="facts">
                {latest.map(
                  ({ key, label, unit, last }) =>
                    last && (
                      <div key={key}>
                        <dt>{t[label]}</dt>
                        <dd>
                          {number(last.value, 1)} {t[unit]}
                          <span className="muted"> · {date(last.date)}</span>
                        </dd>
                      </div>
                    ),
                )}
              </dl>
              <Choice
                label={t.measurements}
                value={kind}
                options={KINDS.map(({ key, label }) => ({ value: key, label: t[label] }))}
                onChange={setKind}
              />
              {chosenReadings.length > 0 ? (
                <TimeChart
                  label={t[chosen.label]}
                  lineLabel={t[chosen.label]}
                  line={chosenReadings}
                  range={current}
                  unit={t[chosen.unit]}
                />
              ) : (
                <p className="muted">{t.noMeasurements}</p>
              )}
            </>
          )}
        </section>
        <Photos rows={rows} onChanged={save} />
      </div>
      {adding && <MeasurementsForm onSaved={save} onClose={() => setAdding(false)} />}
    </div>
  );
}
