import type { SetupCheck } from '@fitness/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiFailure, resumeSession, signIn, signOut, type FailureCode } from './api.ts';
import { directionOf, errorText, messages, parseLanguage, type Messages } from './i18n.ts';

const LANGUAGE_KEY = 'language';

const failureCode = (error: unknown): FailureCode =>
  error instanceof ApiFailure ? error.code : 'internal_error';

function SignIn({ t, notice, onDone }: { t: Messages; notice?: FailureCode; onDone: () => void }) {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await signIn(passphrase);
      onDone();
    } catch (failure) {
      setError(failureCode(failure));
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <p>{t.signInIntro}</p>
      {/* Gives password managers a name to save the passphrase under. */}
      <input type="text" name="username" autoComplete="username" value="owner" readOnly hidden />
      <label htmlFor="passphrase">{t.passphrase}</label>
      <input
        id="passphrase"
        type="password"
        autoComplete="current-password"
        dir="auto"
        required
        value={passphrase}
        onChange={(event) => setPassphrase(event.target.value)}
        aria-describedby={error && 'sign-in-error'}
      />
      {error && (
        <p id="sign-in-error" className="error" role="alert">
          {errorText(t, error)}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? t.signingIn : t.signIn}
      </button>
    </form>
  );
}

function Home({ t, onEnded }: { t: Messages; onEnded: () => void }) {
  const [check, setCheck] = useState<SetupCheck>();
  const [error, setError] = useState<FailureCode>();

  const load = useCallback(() => {
    setError(undefined);
    api<SetupCheck>('/setup/check').then(setCheck, (failure) => {
      const code = failureCode(failure);
      if (code === 'unauthorized') onEnded();
      else setError(code);
    });
  }, [onEnded]);
  useEffect(load, [load]);

  return (
    <>
      <p>{t.signedIn}</p>
      <section className="card">
        <div className="row">
          <h2>{t.database}</h2>
          <p role="status" className={check?.ready ? 'good' : undefined}>
            {check ? (check.ready ? t.databaseReady : t.databaseProblems) : !error && t.loading}
          </p>
        </div>
        {error && (
          <div className="row">
            <p className="error" role="alert">
              {errorText(t, error)}
            </p>
            <button type="button" onClick={load}>
              {t.retry}
            </button>
          </div>
        )}
        {check && !check.ready && (
          <ul dir="ltr">
            {check.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

type View =
  | { name: 'loading' }
  | { name: 'home' }
  | { name: 'signIn'; notice?: FailureCode }
  | { name: 'failed'; code: FailureCode };

export function App() {
  const [language, setLanguage] = useState(() => parseLanguage(localStorage.getItem(LANGUAGE_KEY)));
  const [view, setView] = useState<View>({ name: 'loading' });
  const t = messages[language];
  const other = language === 'en' ? 'ar' : 'en';

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = directionOf(language);
    document.title = t.title;
    localStorage.setItem(LANGUAGE_KEY, language);
  }, [language, t]);

  const resume = useCallback(() => {
    setView({ name: 'loading' });
    resumeSession().then(
      (active) => setView(active ? { name: 'home' } : { name: 'signIn' }),
      (failure) => setView({ name: 'failed', code: failureCode(failure) }),
    );
  }, []);
  useEffect(resume, [resume]);

  const ended = useCallback(() => setView({ name: 'signIn', notice: 'unauthorized' }), []);

  return (
    <main>
      <header>
        <h1>{t.title}</h1>
        <div className="actions">
          <button type="button" lang={other} onClick={() => setLanguage(other)}>
            {t.switchLanguage}
          </button>
          {view.name === 'home' && (
            <button
              type="button"
              onClick={() => {
                signOut();
                setView({ name: 'signIn' });
              }}
            >
              {t.signOut}
            </button>
          )}
        </div>
      </header>
      {view.name === 'loading' && <p role="status">{t.loading}</p>}
      {view.name === 'signIn' && (
        <SignIn t={t} notice={view.notice} onDone={() => setView({ name: 'home' })} />
      )}
      {view.name === 'home' && <Home t={t} onEnded={ended} />}
      {view.name === 'failed' && (
        <section className="card">
          <p className="error" role="alert">
            {errorText(t, view.code)}
          </p>
          <button type="button" onClick={resume}>
            {t.retry}
          </button>
        </section>
      )}
    </main>
  );
}
