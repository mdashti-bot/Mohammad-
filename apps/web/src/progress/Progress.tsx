import { PERIODS, type Period } from '@fitness/shared';
import { useState } from 'react';
import { Choice, useApp } from '../ui.tsx';
import { Awards } from '../home/Awards.tsx';
import { Body } from './Body.tsx';
import { Recovery } from './Recovery.tsx';
import { Training } from './Training.tsx';

const TABS = [
  { key: 'body', label: 'bodyTab' },
  { key: 'training', label: 'trainingTab' },
  { key: 'recovery', label: 'recoveryTab' },
  { key: 'awards', label: 'awardsTab' },
] as const;
export type ProgressTab = (typeof TABS)[number]['key'];

/** `whoop` is how connecting WHOOP ended, right after coming back from its website. */
export function Progress({ whoop, start }: { whoop?: string | null; start: ProgressTab }) {
  const { t } = useApp();
  const [tab, setTab] = useState<ProgressTab>(start);
  const [period, setPeriod] = useState<Period>('quarter');
  return (
    <>
      <div className="row">
        <div className="tabs" role="group" aria-label={t.progress}>
          {TABS.map(({ key, label }) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
              {t[label]}
            </button>
          ))}
        </div>
        {tab !== 'awards' && (
          <Choice
            label={t.period}
            value={period}
            options={PERIODS.map((value) => ({ value, label: t[value] }))}
            onChange={setPeriod}
          />
        )}
      </div>
      {tab === 'body' && <Body period={period} />}
      {tab === 'training' && <Training period={period} />}
      {tab === 'awards' && <Awards />}
      {tab === 'recovery' && (
        <>
          {whoop === 'failed' && (
            <p className="error" role="alert">
              {t.whoopFailed}
            </p>
          )}
          <Recovery period={period} />
        </>
      )}
    </>
  );
}
