import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ApiFailure, type FailureCode } from './api.ts';
import {
  errorText,
  formatDate,
  formatNumber,
  formatShortDate,
  type Language,
  type Messages,
} from './i18n.ts';

export interface AppContextValue {
  t: Messages;
  language: Language;
  /** Returns to the sign-in page. */
  onSessionEnded: () => void;
}
export const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const app = useContext(AppContext);
  if (!app) throw new Error('AppContext is missing');
  const number = (value: number, decimals = 0) => formatNumber(app.language, value, decimals);
  const date = (value: string) => formatDate(app.language, value);
  const shortDate = (value: string, long = false) => formatShortDate(app.language, value, long);
  return { ...app, number, date, shortDate };
}

export const failureCode = (error: unknown): FailureCode =>
  error instanceof ApiFailure ? error.code : 'internal_error';

/** Runs one request at a time, keeping track of whether it is busy and what went wrong. */
export function useTask() {
  const { onSessionEnded } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FailureCode>();
  const running = useRef(false);

  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await task();
    } catch (failure) {
      const code = failureCode(failure);
      if (code === 'unauthorized') onSessionEnded();
      else setError(code);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export function ErrorMessage({ code, onRetry }: { code?: FailureCode; onRetry?: () => void }) {
  const { t } = useApp();
  if (!code) return null;
  return (
    <div className="row">
      <p className="error" role="alert">
        {errorText(t, code)}
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          {t.retry}
        </button>
      )}
    </div>
  );
}

/** A panel over the page. The browser keeps focus inside it and closes it with Escape. */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="row dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" onClick={onClose}>
          {t.close}
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Field({
  label,
  value,
  onChange,
  suffix,
  error,
  optional,
  numeric,
  digits,
  autoFocus,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix?: string;
  error?: string;
  optional?: boolean;
  numeric?: boolean;
  /** A code made of digits, rather than an amount. */
  digits?: boolean;
  autoFocus?: boolean;
  multiline?: boolean;
}) {
  const { t } = useApp();
  const id = useId();
  const shared = {
    id,
    value,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  };
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {suffix && <span className="muted"> ({suffix})</span>}
        {optional && <span className="muted"> · {t.optional}</span>}
      </label>
      {multiline ? (
        <textarea
          {...shared}
          dir="auto"
          rows={4}
          maxLength={2000}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          {...shared}
          type="text"
          inputMode={numeric ? 'decimal' : digits ? 'numeric' : undefined}
          dir={numeric || digits ? 'ltr' : 'auto'}
          autoComplete="off"
          autoFocus={autoFocus}
          maxLength={numeric ? 12 : 200}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {error && (
        <p id={`${id}-error`} className="error">
          {error}
        </p>
      )}
    </div>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Progress toward a target. The figures beside it carry the meaning; the bar repeats it. */
export function Meter({ label, value, target, kind }: {
  label: string;
  value: number;
  target: number;
  kind: string;
}) {
  const percent = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  return (
    <div
      className="meter"
      data-kind={kind}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={target}
      aria-valuenow={Math.min(value, target)}
      aria-valuetext={`${Math.round(value)} / ${Math.round(target)}`}
    >
      <span style={{ inlineSize: `${percent}%` }} />
    </div>
  );
}
