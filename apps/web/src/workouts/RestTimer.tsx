import { useEffect, useState } from 'react';
import { useApp } from '../ui.tsx';
import { draftStore } from './draft.ts';

let audio: AudioContext | undefined;

/** Phones only allow sound that was prepared during a tap. */
export function prepareSound(): void {
  audio ??= new AudioContext();
  void audio.resume();
}

function beep(): void {
  if (audio?.state !== 'running') return;
  for (const delay of [0, 0.3, 0.6]) {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 880;
    volume.gain.value = 0.2;
    tone.connect(volume).connect(audio.destination);
    tone.start(audio.currentTime + delay);
    tone.stop(audio.currentTime + delay + 0.15);
  }
}

/** Counts down to a fixed moment, so it stays right when the phone pauses the page. */
export function RestTimer({ until }: { until: number }) {
  const { t } = useApp();
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  const over = left === 0;

  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) {
        clearInterval(timer);
        beep();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [until]);

  const setUntil = (restUntil: number | null) => draftStore.update((draft) => ({ ...draft, restUntil }));
  return (
    <div className="rest-timer">
      <p role="status">
        {over ? t.restOver : t.rest}
      </p>
      {!over && (
        <p className="figure timer" dir="ltr">
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </p>
      )}
      <button type="button" onClick={() => setUntil(Math.max(until, Date.now()) + 30_000)}>
        {t.restAdd}
      </button>
      <button type="button" onClick={() => setUntil(null)}>
        {over ? t.close : t.skip}
      </button>
    </div>
  );
}
