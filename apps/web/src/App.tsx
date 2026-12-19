import type { ApiResponse, Health } from '@fitness/shared';
import { useEffect, useState } from 'react';
import { directionOf, messages, parseLanguage } from './i18n';

const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '';
const LANGUAGE_KEY = 'language';

type Connection = 'checking' | 'online' | 'offline' | 'unconfigured';

function useConnection(): Connection {
  const [state, setState] = useState<Connection>(API_BASE_URL ? 'checking' : 'unconfigured');
  useEffect(() => {
    if (!API_BASE_URL) return;
    const controller = new AbortController();
    fetch(new URL('/health', API_BASE_URL), { signal: controller.signal })
      .then((res) => res.json() as Promise<ApiResponse<Health>>)
      .then((body) => setState(body.ok ? 'online' : 'offline'))
      .catch(() => {
        if (!controller.signal.aborted) setState('offline');
      });
    return () => controller.abort();
  }, []);
  return state;
}

export function App() {
  const [language, setLanguage] = useState(() => parseLanguage(localStorage.getItem(LANGUAGE_KEY)));
  const connection = useConnection();
  const t = messages[language];

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = directionOf(language);
    document.title = t.title;
    localStorage.setItem(LANGUAGE_KEY, language);
  }, [language, t]);

  const other = language === 'en' ? 'ar' : 'en';
  return (
    <main>
      <header>
        <h1>{t.title}</h1>
        <button type="button" lang={other} onClick={() => setLanguage(other)}>
          {t.switchLanguage}
        </button>
      </header>
      <p>{t.subtitle}</p>
      <section className="card">
        <h2>{t.connection}</h2>
        <p className="status" data-state={connection} role="status">
          {t[connection]}
        </p>
      </section>
    </main>
  );
}
