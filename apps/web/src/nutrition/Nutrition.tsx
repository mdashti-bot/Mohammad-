import { useState } from 'react';
import { useApp } from '../ui.tsx';
import { Dishes } from './Dishes.tsx';
import { NutritionDay } from './NutritionDay.tsx';
import { Report } from './Report.tsx';

const TABS = [
  { key: 'day', label: 'dayTab' },
  { key: 'dishes', label: 'dishesTab' },
  { key: 'report', label: 'reportTab' },
] as const;

export function Nutrition({ onSetTargets }: { onSetTargets: () => void }) {
  const { t } = useApp();
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('day');
  return (
    <>
      <div className="tabs" role="group" aria-label={t.nutrition}>
        {TABS.map(({ key, label }) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
            {t[label]}
          </button>
        ))}
      </div>
      {tab === 'day' && <NutritionDay onSetTargets={onSetTargets} />}
      {tab === 'dishes' && <Dishes />}
      {tab === 'report' && <Report />}
    </>
  );
}
