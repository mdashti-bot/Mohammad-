import { normalizeBarcode, type BarcodeResult } from '@fitness/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { ErrorMessage, Field, useApp, useTask } from '../ui.tsx';

/** Safari on iPhone has no barcode reader of its own, so this one is fetched the first time it is needed. */
async function loadReader() {
  const [{ prepareZXingModule, readBarcodes }, { default: file }] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  // Without this it would be fetched from another company's server.
  prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? file : prefix + path) },
  });
  return async (image: ImageData): Promise<string | null> => {
    const [found] = await readBarcodes(image, {
      formats: ['EAN13', 'EAN8', 'UPCA'],
      tryHarder: true,
      maxNumberOfSymbols: 1,
    });
    return found ? normalizeBarcode(found.text) : null;
  };
}

const PAUSE_MS = 150;
const MAX_WIDTH = 960;

function Camera({ onCode }: { onCode: (code: string) => void }) {
  const { t } = useApp();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'on' | 'blocked'>('starting');
  const report = useRef(onCode);
  report.current = onCode;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    async function start() {
      const view = video.current!;
      const [opened, read] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        }),
        loadReader(),
      ]);
      stream = opened;
      if (stopped) return stop();
      view.srcObject = stream;
      await view.play();
      setState('on');
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      let last: string | null = null;
      while (!stopped) {
        if (view.videoWidth > 0) {
          const scale = Math.min(1, MAX_WIDTH / view.videoWidth);
          canvas.width = Math.round(view.videoWidth * scale);
          canvas.height = Math.round(view.videoHeight * scale);
          context.drawImage(view, 0, 0, canvas.width, canvas.height);
          const code = await read(context.getImageData(0, 0, canvas.width, canvas.height));
          // Two equal readings in a row, since a blurred one can pass the check digit by luck.
          if (code && code === last && !stopped) {
            stopped = true;
            stop();
            return report.current(code);
          }
          last = code;
        }
        await new Promise((done) => setTimeout(done, PAUSE_MS));
      }
    }
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    start().catch(() => {
      stop();
      if (!stopped) setState('blocked');
    });
    return () => {
      stopped = true;
      stop();
    };
  }, []);

  return (
    <>
      <div className="camera" hidden={state === 'blocked'}>
        <video ref={video} muted playsInline />
        <span className="camera-frame" aria-hidden="true" />
      </div>
      <p className={state === 'blocked' ? 'error' : 'muted'} role="status">
        {state === 'starting' ? t.startingCamera : state === 'on' ? t.scanHint : t.cameraBlocked}
      </p>
    </>
  );
}

export function Scanner({ onFound }: { onFound: (result: BarcodeResult) => void }) {
  const { t } = useApp();
  const { busy, error, run } = useTask();
  const [number, setNumber] = useState('');
  const [invalid, setInvalid] = useState(false);
  /** Set once the camera has read a code, so a failed lookup can be tried again. */
  const [code, setCode] = useState<string>();

  const lookUp = (barcode: string) =>
    void run(async () => onFound(await api<BarcodeResult>(`/nutrition/barcode?code=${barcode}`)));
  function submit(event: FormEvent) {
    event.preventDefault();
    const barcode = normalizeBarcode(number);
    setInvalid(!barcode);
    if (barcode) lookUp(barcode);
  }
  return (
    <div className="stack">
      {code ? (
        <p role="status">{busy ? t.lookingUp : code}</p>
      ) : (
        <Camera
          onCode={(barcode) => {
            setCode(barcode);
            setNumber(barcode);
            lookUp(barcode);
          }}
        />
      )}
      <ErrorMessage code={error} onRetry={code ? () => lookUp(code) : undefined} />
      <form className="row" onSubmit={submit} noValidate>
        <Field
          label={t.barcodeNumber}
          digits
          value={number}
          onChange={(value) => {
            setInvalid(false);
            setNumber(value);
          }}
          error={invalid ? t.errorBarcode : undefined}
        />
        <button type="submit" disabled={busy || !number.trim()}>
          {busy ? t.lookingUp : t.lookUp}
        </button>
      </form>
    </div>
  );
}
