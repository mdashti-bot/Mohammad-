import { PERIODS, type Period } from '@fitness/shared';
import { useState } from 'react';
import { Choice, useApp } from '../ui.tsx';
import { Body } from './Body.tsx';
import { Recovery } from './Recovery.tsx';
import { Training } from './Training.tsx';

const TABS = [
  { key: 'body', label: 'bodyTab' },
  { key: 'training', label: 'trainingTab' },
  { key: 'recovery', label: 'recoveryTab' },
] as const;

/** `whoop` is how connecting WHOOP ended, right after coming back from its website. */
export function Progress({ whoop }: { whoop?: string | null }) {
  const { t } = useApp();
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>(whoop ? 'recovery' : 'body');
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
        <Choice
          label={t.period}
          value={period}
          options={PERIODS.map((value) => ({ value, label: t[value] }))}
          onChange={setPeriod}
        />
      </div>
      {tab === 'body' && <Body period={period} />}
      {tab === 'training' && <Training period={period} />}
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
