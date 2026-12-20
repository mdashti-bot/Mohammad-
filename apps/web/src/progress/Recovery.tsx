import {
  addDays,
  comparePeriods,
  todayInKuwait,
  type Period,
  type RecoveryDay,
  type WhoopStatus,
  type WhoopSyncResult,
} from '@fitness/shared';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { asText, readNumbers } from '../form.ts';
import type { Messages } from '../i18n.ts';
import { Choice, ErrorMessage, Field, useApp, useTask } from '../ui.tsx';
import { DateField } from './Body.tsx';
import { TimeChart } from './charts.tsx';

const SCALES = ['sleepQuality', 'soreness', 'fatigue', 'energy'] as const;
type ScaleKey = (typeof SCALES)[number];

/** How many days "Import earlier days" reaches back, and how many the Worker copies at a time. */
const IMPORT_DAYS = 30;
const WINDOW_DAYS = 3;

interface Metric {
  key: string;
  label: keyof Messages;
  unit?: keyof Messages;
  decimals?: number;
  read: (day: RecoveryDay) => number | null;
}
const METRICS: Metric[] = [
  { key: 'sleep', label: 'sleepHours', unit: 'hours', read: (d) => d.sleepHours },
  ...SCALES.map((key): Metric => ({ key, label: key, read: (d) => d[key] })),
  { key: 'recovery', label: 'recoveryScore', unit: 'percent', read: (d) => d.whoop.recovery },
  { key: 'hrv', label: 'hrv', unit: 'ms', read: (d) => d.whoop.hrvMs },
  { key: 'rhr', label: 'restingHr', unit: 'bpm', read: (d) => d.whoop.restingHr },
  { key: 'strain', label: 'strain', read: (d) => d.whoop.strain },
  { key: 'performance', label: 'sleepPerformance', unit: 'percent', read: (d) => d.whoop.sleepPerformance },
];

function Scale({
  label,
  low,
  high,
  value,
  onChange,
}: {
  label: string;
  low: string;
  high: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const { number } = useApp();
  const id = useId();
  return (
    <div className="field" role="group" aria-labelledby={id}>
      <span id={id}>{label}</span>
      <div className="buttons">
        {[1, 2, 3, 4, 5].map((step) => (
          <button
            key={step}
            type="button"
            aria-pressed={value === step}
            // Tapping the chosen number again clears it.
            onClick={() => onChange(value === step ? null : step)}
          >
            {number(step)}
          </button>
        ))}
      </div>
      <span className="row muted small" aria-hidden="true">
        <span>1 = {low}</span>
        <span>5 = {high}</span>
      </span>
    </div>
  );
}

function CheckIn({
  date,
  day,
  onSaved,
}: {
  date: string;
  day: RecoveryDay | undefined;
  onSaved: (change: Partial<RecoveryDay>) => void;
}) {
  const { t } = useApp();
  const { busy, error, run } = useTask();
  const measured = day?.sleepFrom === 'whoop';
  const [hours, setHours] = useState(measured ? '' : asText(day?.sleepHours));
  const [scales, setScales] = useState<Record<ScaleKey, number | null>>({
    sleepQuality: day?.sleepQuality ?? null,
    soreness: day?.soreness ?? null,
    fatigue: day?.fatigue ?? null,
    energy: day?.energy ?? null,
  });
  const [restDay, setRestDay] = useState(day?.restDay ?? false);
  const [notes, setNotes] = useState(day?.notes ?? '');
  const [saved, setSaved] = useState(false);
  const { values, errors, valid } = readNumbers(t, { hours }, { hours: { min: 0, max: 24, optional: true } });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    const entry = { ...scales, restDay, notes: notes.trim() || null };
    void run(async () => {
      await api('/recovery', 'POST', { date, ...entry, ...(!measured && { sleepHours: values.hours }) });
      onSaved({
        ...entry,
        ...(!measured && {
          sleepHours: values.hours,
          sleepFrom: values.hours === null ? null : ('manual' as const),
        }),
      });
      setSaved(true);
    });
  }
  const scale = (key: ScaleKey, low: string, high: string) => (
    <Scale
      label={t[key]}
      low={low}
      high={high}
      value={scales[key]}
      onChange={(value) => {
        setSaved(false);
        setScales((all) => ({ ...all, [key]: value }));
      }}
    />
  );
  return (
    <form className="stack" onSubmit={submit} noValidate>
      {!measured && (
        <Field
          label={t.sleepHours}
          suffix={t.hours}
          numeric
          optional
          value={hours}
          onChange={(value) => {
            setSaved(false);
            setHours(value);
          }}
          error={errors.hours}
        />
      )}
      {scale('sleepQuality', t.poor, t.excellent)}
      {scale('soreness', t.none, t.severe)}
      {scale('fatigue', t.none, t.severe)}
      {scale('energy', t.veryLow, t.veryHigh)}
      <label className="check">
        <input
          type="checkbox"
          checked={restDay}
          onChange={(event) => {
            setSaved(false);
            setRestDay(event.target.checked);
          }}
        />
        {t.restDay}
      </label>
      <Field
        label={t.note}
        optional
        value={notes}
        onChange={(value) => {
          setSaved(false);
          setNotes(value);
        }}
      />
      <ErrorMessage code={error} />
      <div className="row start">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t.saving : t.saveCheckIn}
        </button>
        <p className="good" role="status">
          {saved && t.saved}
        </p>
      </div>
    </form>
  );
}

function WhoopCard({ onSynced }: { onSynced: () => void }) {
  const { t, number, language } = useApp();
  const { busy, error, run } = useTask();
  const [status, setStatus] = useState<WhoopStatus>();
  const [progress, setProgress] = useState<number>();
  const [confirming, setConfirming] = useState(false);
  const load = async () => setStatus(await api<WhoopStatus>('/whoop/status'));
  useEffect(() => void run(load), []);

  const sync = (days: number) =>
    void run(async () => {
      try {
        for (let back = 0; back < days; back += WINDOW_DAYS) {
          if (days > WINDOW_DAYS) setProgress(back);
          await api<WhoopSyncResult>('/whoop/sync', 'POST', { last: addDays(todayInKuwait(), -back) });
        }
      } finally {
        setProgress(undefined);
        // Also after a failure, which may mean that WHOOP has to be connected again.
        await load();
      }
      onSynced();
    });

  return (
    <section className="card">
      <div className="row">
        <h2>WHOOP</h2>
        {status?.connected && <span className="good small">{t.whoopConnected}</span>}
      </div>
      {status && !status.configured && <p className="muted">{t.whoopLater}</p>}
      {status?.configured && !status.connected && (
        <>
          <p className="muted">{t.whoopConnectText}</p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                location.href = (await api<{ url: string }>('/whoop/connect', 'POST')).url;
              })
            }
          >
            {t.whoopConnect}
          </button>
        </>
      )}
      {status?.connected && (
        <>
          {status.lastSync && (
            <p className={status.lastSync.ok ? 'muted small' : 'error small'}>
              {status.lastSync.ok ? t.lastSync : t.lastSyncFailed}:{' '}
              {new Intl.DateTimeFormat(language === 'ar' ? 'ar-u-nu-latn-ca-gregory' : 'en-GB', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Kuwait',
              }).format(new Date(status.lastSync.at))}
            </p>
          )}
          <div className="row start">
            <button type="button" className="primary" disabled={busy} onClick={() => sync(WINDOW_DAYS)}>
              {busy && progress === undefined ? t.loading : t.syncNow}
            </button>
            <button type="button" disabled={busy} onClick={() => sync(IMPORT_DAYS)}>
              {progress === undefined ? t.importEarlier : `${number(progress)} / ${number(IMPORT_DAYS)}`}
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => {
                if (!confirming) return setConfirming(true);
                void run(async () => {
                  await api('/whoop/disconnect', 'POST');
                  setConfirming(false);
                  await load();
                });
              }}
            >
              {confirming ? t.confirmDisconnect : t.disconnect}
            </button>
          </div>
        </>
      )}
      <ErrorMessage code={error} />
    </section>
  );
}

function WhoopSummary({ day }: { day: RecoveryDay }) {
  const { t, number, date } = useApp();
  const { whoop } = day;
  const minutes = (value: number | null) =>
    value === null ? null : `${number(Math.floor(value / 60))}:${String(value % 60).padStart(2, '0')}`;
  const facts: [string, string | null][] = [
    [t.recoveryScore, whoop.recovery === null ? null : `${number(whoop.recovery)}${t.percent}`],
    [t.hrv, whoop.hrvMs === null ? null : `${number(whoop.hrvMs)} ${t.ms}`],
    [t.restingHr, whoop.restingHr === null ? null : `${number(whoop.restingHr)} ${t.bpm}`],
    [t.strain, whoop.strain === null ? null : number(whoop.strain, 1)],
    [t.sleepPerformance, whoop.sleepPerformance === null ? null : `${number(whoop.sleepPerformance)}${t.percent}`],
    [t.caloriesBurned, whoop.caloriesBurned === null ? null : `${number(whoop.caloriesBurned)} ${t.kcal}`],
  ];
  const stages: [string, string | null][] = [
    [t.deepSleep, minutes(whoop.deepMin)],
    [t.remSleep, minutes(whoop.remMin)],
    [t.lightSleep, minutes(whoop.lightMin)],
    [t.awake, minutes(whoop.awakeMin)],
  ];
  const known = (items: [string, string | null][]) => items.filter(([, value]) => value !== null);
  return (
    <section className="card">
      <div className="row">
        <h2>{t.latestWhoop}</h2>
        <span className="muted small">{date(day.date)}</span>
      </div>
      <dl className="tiles">
        {known(facts).map(([label, value]) => (
          <div key={label} className="tile">
            <dt>{label}</dt>
            <dd>
              <strong>{value}</strong>
            </dd>
          </div>
        ))}
      </dl>
      {known(stages).length > 0 && (
        <>
          <h3>{t.sleepStages}</h3>
          <dl className="facts">
            {known(stages).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <bdi dir="ltr">{value}</bdi>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

const emptyDay = (date: string): RecoveryDay => ({
  date,
  sleepHours: null,
  sleepFrom: null,
  sleepQuality: null,
  soreness: null,
  fatigue: null,
  energy: null,
  restDay: false,
  notes: null,
  whoop: {
    recovery: null,
    hrvMs: null,
    restingHr: null,
    strain: null,
    caloriesBurned: null,
    sleepPerformance: null,
    lightMin: null,
    deepMin: null,
    remMin: null,
    awakeMin: null,
  },
});

export function Recovery({ period }: { period: Period }) {
  const { t, number } = useApp();
  const { error, run } = useTask();
  const [days, setDays] = useState<RecoveryDay[]>();
  const [date, setDate] = useState(todayInKuwait);
  const [chosen, setChosen] = useState('sleep');
  const load = () => void run(async () => setDays(await api<RecoveryDay[]>('/recovery')));
  useEffect(load, []);

  if (!days) {
    return error ? <ErrorMessage code={error} onRetry={load} /> : <p role="status">{t.loading}</p>;
  }
  const { current } = comparePeriods(period, todayInKuwait());
  const shown = days.filter((day) => day.date >= current.from && day.date <= current.to);
  const readings = (metric: Metric) =>
    shown.flatMap((day) => {
      const value = metric.read(day);
      return value === null ? [] : [{ date: day.date, value }];
    });
  const available = METRICS.filter((metric) => days.some((day) => metric.read(day) !== null));
  const metric = available.find(({ key }) => key === chosen) ?? available[0];
  const line = metric ? readings(metric) : [];
  const unit = metric?.unit ? t[metric.unit] : '';
  const average = line.length > 0 ? line.reduce((sum, point) => sum + point.value, 0) / line.length : null;
  const selected = days.find((day) => day.date === date);
  const latestWhoop = days
    .filter((day) => Object.values(day.whoop).some((value) => value !== null))
    .at(-1);

  const save = (change: Partial<RecoveryDay>) =>
    setDays((all = []) => {
      const day = { ...(all.find((d) => d.date === date) ?? emptyDay(date)), ...change };
      return [...all.filter((d) => d.date !== date), day].sort((a, b) => a.date.localeCompare(b.date));
    });

  return (
    <div className="columns">
      <section className="card">
        <h2>{t.checkIn}</h2>
        <DateField value={date} onChange={setDate} />
        <CheckIn
          // Starts again for another date, or when WHOOP has filled in the sleep.
          key={`${date}-${selected?.sleepFrom === 'whoop'}`}
          date={date}
          day={selected}
          onSaved={save}
        />
      </section>
      <div className="stack">
        {latestWhoop && <WhoopSummary day={latestWhoop} />}
        <section className="card">
          <h2>{t.trends}</h2>
          {metric ? (
            <>
              <Choice
                label={t.measure}
                value={metric.key}
                options={available.map(({ key, label }) => ({ value: key, label: t[label] }))}
                onChange={setChosen}
              />
              <p className="muted">
                {average !== null && (
                  <>
                    {t.average}: {number(average, 1)} {unit} ·{' '}
                  </>
                )}
                {t.restDays}: {number(shown.filter((day) => day.restDay).length)}
              </p>
              {line.length > 0 ? (
                <TimeChart
                  key={metric.key}
                  label={t[metric.label]}
                  lineLabel={t[metric.label]}
                  line={line}
                  range={current}
                  unit={unit}
                  whole={SCALES.includes(metric.key as ScaleKey)}
                />
              ) : (
                <p className="muted">{t.nothingRecorded}</p>
              )}
            </>
          ) : (
            <p className="muted">{t.noCheckIns}</p>
          )}
          <p className="muted small">{t.notMedical}</p>
        </section>
        <WhoopCard onSynced={load} />
      </div>
    </div>
  );
}
