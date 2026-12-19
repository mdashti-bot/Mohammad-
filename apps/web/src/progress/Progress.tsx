import { PERIODS, type Period } from '@fitness/shared';
import { useState } from 'react';
import { Choice, useApp } from '../ui.tsx';
import { Body } from './Body.tsx';
import { Training } from './Training.tsx';

export function Progress() {
  const { t } = useApp();
  const [tab, setTab] = useState<'body' | 'training'>('body');
  const [period, setPeriod] = useState<Period>('quarter');
  return (
    <>
      <div className="row">
        <div className="tabs" role="group" aria-label={t.progress}>
          <button type="button" aria-pressed={tab === 'body'} onClick={() => setTab('body')}>
            {t.bodyTab}
          </button>
          <button type="button" aria-pressed={tab === 'training'} onClick={() => setTab('training')}>
            {t.trainingTab}
          </button>
        </div>
        <Choice
          label={t.period}
          value={period}
          options={PERIODS.map((value) => ({ value, label: t[value] }))}
          onChange={setPeriod}
        />
      </div>
      {tab === 'body' ? <Body period={period} /> : <Training period={period} />}
    </>
  );
}
