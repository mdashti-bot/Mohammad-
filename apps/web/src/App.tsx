import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { resumeSession, signIn, signOut, type FailureCode } from './api.ts';
import { directionOf, errorText, messages, parseLanguage } from './i18n.ts';
import { awardsChecked } from './home/checked.ts';
import { Home, type OpenScreen } from './home/Home.tsx';
import { Nutrition } from './nutrition/Nutrition.tsx';
import { Progress, type ProgressTab } from './progress/Progress.tsx';
import { Settings } from './Settings.tsx';
import { AppContext, ErrorMessage, failureCode, useApp } from './ui.tsx';
import { draftStore, forgetWorkout } from './workouts/draft.ts';
import { Workouts } from './workouts/Workouts.tsx';

const LANGUAGE_KEY = 'language';

function SignIn({ notice, onDone }: { notice?: FailureCode; onDone: () => void }) {
  const { t } = useApp();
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
    <form className="card narrow" onSubmit={submit}>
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

/** Set when WHOOP has just sent the browser back here. Read once, then removed from the address. */
const whoopOutcome = new URLSearchParams(location.search).get('whoop');
if (whoopOutcome) history.replaceState(null, '', location.pathname);

const screens = ['home', 'nutrition', 'workouts', 'progress'] as const;
type Screen = (typeof screens)[number] | 'settings';

type View =
  | { name: 'loading' }
  | { name: 'home' }
  | { name: 'signIn'; notice?: FailureCode }
  | { name: 'failed'; code: FailureCode };

export function App() {
  const [language, setLanguage] = useState(() => parseLanguage(localStorage.getItem(LANGUAGE_KEY)));
  const [view, setView] = useState<View>({ name: 'loading' });
  const [screen, setScreen] = useState<Screen>(() =>
    whoopOutcome ? 'progress' : draftStore.get() ? 'workouts' : 'home',
  );
  const [progressTab, setProgressTab] = useState<ProgressTab>(whoopOutcome ? 'recovery' : 'body');
  const open: OpenScreen = (next, tab) => {
    if (tab) setProgressTab(tab);
    setScreen(next);
    scrollTo(0, 0);
  };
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

  const context = useMemo(
    () => ({
      t,
      language,
      onSessionEnded: () => setView({ name: 'signIn', notice: 'unauthorized' }),
    }),
    [t, language],
  );

  return (
    <AppContext value={context}>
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
                aria-label={t.settings}
                title={t.settings}
                aria-current={screen === 'settings' ? 'page' : undefined}
                onClick={() => open('settings')}
              >
                <span className="gear" aria-hidden="true">
                  ⚙
                </span>
              </button>
            )}
          </div>
        </header>
        {view.name === 'loading' && <p role="status">{t.loading}</p>}
        {view.name === 'signIn' && (
          <SignIn notice={view.notice} onDone={() => setView({ name: 'home' })} />
        )}
        {view.name === 'failed' && (
          <section className="card">
            <ErrorMessage code={view.code} onRetry={resume} />
          </section>
        )}
        {view.name === 'home' && (
          <>
            <nav className="tabs" aria-label={t.title}>
              {screens.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-current={screen === name ? 'page' : undefined}
                  onClick={() => open(name, name === 'progress' ? 'body' : undefined)}
                >
                  {t[name]}
                </button>
              ))}
            </nav>
            {screen === 'home' && <Home open={open} />}
            {screen === 'nutrition' && <Nutrition onSetTargets={() => open('settings')} />}
            {screen === 'workouts' && <Workouts />}
            {screen === 'progress' && <Progress key={progressTab} whoop={whoopOutcome} start={progressTab} />}
            {screen === 'settings' && (
              <Settings
                onSignOut={() => {
                  signOut();
                  forgetWorkout();
                  awardsChecked.forget();
                  setScreen('home');
                  setView({ name: 'signIn' });
                }}
              />
            )}
          </>
        )}
      </main>
    </AppContext>
  );
}
