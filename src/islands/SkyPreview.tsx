// w17 — preview controls only. No storage writes, no external weather requests.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  advanceHour, formatHour, INITIAL_HOUR, INITIAL_SPEED, phaseLabel, PREVIEW_PLACE,
  previewFrame, previewClockLabel, previewSolarNoon, previewRenderer, previewFallback, previewInk, previewDependenciesReady, PREVIEW_TIME_ZONE,
  sliderHour, SPEED_OPTIONS, THEME_OPTIONS, requestPreviewPlace, WEATHER_OPTIONS,
  type PreviewSpeed, type PreviewTheme, type PreviewWeather,
} from './skypreview';

type Connection = EventTarget & { readonly saveData?: boolean };
const dataConnection = () => (navigator as Navigator & { connection?: Connection }).connection;
// Temporary optional stylesheet import until w13 is on staging.
const fallbackStyles = import.meta.glob('../styles/sky.css', { eager: true });
const hasSkyStyles = Object.keys(fallbackStyles).length > 0;

export default function SkyPreview({ locationEnabled = false }: { locationEnabled?: boolean }) {
  const [hour, setHour] = useState(INITIAL_HOUR);
  const [speed, setSpeed] = useState<PreviewSpeed>(INITIAL_SPEED);
  const [weather, setWeather] = useState<PreviewWeather>('auto');
  const [theme, setTheme] = useState<PreviewTheme>('device');
  const [playing, setPlaying] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [phone, setPhone] = useState(false);
  const [place, setPlace] = useState(PREVIEW_PLACE);
  const [timeZone, setTimeZone] = useState(PREVIEW_TIME_ZONE);
  const [location, setLocation] = useState<'off' | 'pending' | 'on' | 'denied' | 'unavailable'>('off');
  const locationRequest = useRef<(() => void) | undefined>(undefined);
  const frame = previewFrame(hour, weather, theme, place, timeZone);
  const frameRef = useRef(frame);
  const noon = useMemo(() => previewSolarNoon(place, timeZone), [place, timeZone]);
  const phase = phaseLabel(frame.dayFraction * 24, frame.weather, frame.sun.altitudeDeg, noon);
  const altitude = frame.sun.altitudeDeg.toFixed(0);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const connection = dataConnection();
    const sync = () => {
      const still = media.matches || Boolean(connection?.saveData);
      setReduced(still);
      if (still) setPlaying(false);
    };
    sync();
    if (!media.matches && !connection?.saveData) setPlaying(true);
    media.addEventListener('change', sync);
    connection?.addEventListener('change', sync);
    return () => {
      media.removeEventListener('change', sync);
      connection?.removeEventListener('change', sync);
    };
  }, []);

  useEffect(() => {
    if (!playing || reduced) return;
    let id: number | null = null;
    let last: number | undefined;
    const schedule = () => {
      if (!document.hidden && id === null) id = requestAnimationFrame(tick);
    };
    function tick(now: number) {
      id = null;
      if (document.hidden) return;
      if (last === undefined) last = now;
      if (now - last >= 1000 / 30) {
        const elapsed = (now - last) / 1000;
        last = now;
        setHour(previous => advanceHour(previous, elapsed, speed));
      }
      schedule();
    }
    const stop = () => {
      if (id !== null) cancelAnimationFrame(id);
      id = null;
      last = undefined;
    };
    const visibility = () => {
      if (document.hidden) stop();
      else schedule();
    };
    document.addEventListener('visibilitychange', visibility);
    schedule();
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      stop();
    };
  }, [playing, reduced, speed]);

  // The renderer samples the newest frame. The still layer also updates when
  // the clock is paused, scrubbed, or WebGL is unavailable.
  useEffect(() => {
    frameRef.current = frame;
    const backdrop = document.getElementById('sky-preview-backdrop');
    if (backdrop && hasSkyStyles) previewFallback?.(backdrop, frame);
  }, [frame]);

  useEffect(() => {
    const createRenderer = previewRenderer;
    if (!createRenderer) return;
    const backdrop = document.getElementById('sky-preview-backdrop');
    if (!backdrop) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const connection = dataConnection();
    let canvas: HTMLCanvasElement | undefined;
    let dispose: (() => void) | undefined;
    let contextLost = false;
    const stop = () => {
      const old = canvas;
      canvas = undefined;
      try { dispose?.(); } finally {
        dispose = undefined;
        old?.remove();
      }
    };
    const sync = () => {
      if (media.matches || connection?.saveData || contextLost) {
        stop();
        return;
      }
      if (canvas) return;
      const candidate = document.createElement('canvas');
      candidate.setAttribute('aria-hidden', 'true');
      candidate.addEventListener('webglcontextlost', () => {
        contextLost = true;
        stop();
      }, { once: true });
      // Attach first so W10's initial synchronous resize sees the real frame.
      canvas = candidate;
      backdrop.append(candidate);
      try {
        const cleanup = createRenderer(candidate, () => frameRef.current, {
          lightningSeed: 20261214,
          onFallback: () => {
            if (candidate === canvas) stop();
          },
        });
        if (!cleanup || contextLost || canvas !== candidate) {
          cleanup?.();
          if (canvas === candidate) stop();
          return;
        }
        dispose = cleanup;
      } catch {
        candidate.remove();
        stop();
      }
    };
    media.addEventListener('change', sync);
    connection?.addEventListener('change', sync);
    sync();
    return () => {
      media.removeEventListener('change', sync);
      connection?.removeEventListener('change', sync);
      stop();
    };
  }, []);

  // Use W16's paired backplates/ink and leave the stored footer preference
  // alone. Before W16 lands, the temporary adapter uses the old palette attr.
  useEffect(() => {
    const root = document.documentElement;
    const previousInk = root.getAttribute('data-sky-ink');
    const previousTheme = root.getAttribute('data-theme');
    const meta = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))
      .map(element => ({ element, content: element.content }));
    const onTheme = (event: Event) => {
      const choice = (event as CustomEvent<unknown>).detail;
      if (choice === 'light' || choice === 'dark' || choice === 'device') setTheme(choice);
    };
    if (previewInk) root.addEventListener(previewInk.SKY_THEME_CHANGE_EVENT, onTheme);
    return () => {
      if (previousInk === null) root.removeAttribute('data-sky-ink');
      else root.setAttribute('data-sky-ink', previousInk);
      if (previewInk) root.removeEventListener(previewInk.SKY_THEME_CHANGE_EVENT, onTheme);
      else if (previousTheme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', previousTheme);
      for (const item of meta) item.element.content = item.content;
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (previewInk) previewInk.applySkyInk(root, frame);
    else root.dataset.theme = frame.ink === 'light' ? 'dark' : 'light';
    const stage = document.getElementById('sky-preview-stage');
    if (stage) {
      stage.dataset.skyInk = frame.ink;
      stage.dataset.phone = String(phone);
    }
  }, [frame.ink, phone]);

  useEffect(() => () => { locationRequest.current?.(); }, []);

  function toggleLocation() {
    if (!locationEnabled) return;
    locationRequest.current?.();
    if (location === 'on' || location === 'pending') {
      setPlace(PREVIEW_PLACE);
      setTimeZone(PREVIEW_TIME_ZONE);
      setLocation('off');
      return;
    }
    setLocation('pending');
    locationRequest.current = requestPreviewPlace(navigator.geolocation, result => {
      if (result.status === 'on') {
        setPlace(result.place);
        setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || PREVIEW_TIME_ZONE);
      }
      setLocation(result.status);
    });
  }

  return (
    <section className="sky-preview-controls" aria-labelledby="sky-preview-heading">
      <h2 id="sky-preview-heading" className="display">The living sky, over one full day</h2>
      <p className="sky-preview-clock">
        <strong>{previewClockLabel(hour, frame.dayFraction)}</strong>{' · '}
        <span>{phase} · sun {altitude}°</span>
      </p>
      <div className="sky-preview-row">
        <button type="button" className="sky-preview-play" aria-pressed={playing}
          disabled={reduced} onClick={() => setPlaying(p => !p)}>{playing ? 'Pause' : 'Play'}</button>
        <div className="sky-preview-slider">
          <input id="sky-preview-hour" type="range" min={0} max={24} step={0.01}
            value={hour} aria-label="Time of day" aria-valuetext={formatHour(hour)}
            onChange={event => setHour(sliderHour(event.currentTarget.valueAsNumber))} />
          <div className="sky-preview-ticks" aria-hidden="true">
            <span>12 AM</span><span>6 AM</span><span>Noon</span><span>6 PM</span><span>12 AM</span>
          </div>
        </div>
      </div>
      <div className="sky-preview-row">
        <label>Weather
          <select value={weather} onChange={event => {
            const value = WEATHER_OPTIONS.find(([key]) => key === event.currentTarget.value)?.[0];
            if (value) setWeather(value);
          }}>
            {WEATHER_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label>Speed
          <select value={speed} onChange={event => {
            const value = SPEED_OPTIONS.find(([key]) => key === Number(event.currentTarget.value))?.[0];
            if (value) setSpeed(value);
          }}>
            {SPEED_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label>Theme
          <select value={theme} onChange={event => {
            const value = THEME_OPTIONS.find(([key]) => key === event.currentTarget.value)?.[0];
            if (value) setTheme(value);
          }}>
            {THEME_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <button type="button" aria-pressed={phone} onClick={() => setPhone(p => !p)}>
          {phone ? 'Desktop view' : 'Phone view'}
        </button>
        {locationEnabled && <button type="button" aria-pressed={location === 'on' || location === 'pending'} onClick={toggleLocation}>
          {location === 'on' ? 'Turn off location' : location === 'pending' ? 'Cancel location' : 'Turn on location'}
        </button>}
      </div>
      <p role="status" className="sky-preview-note">
        {location === 'on' ? 'Location enabled for this preview only.' :
          location === 'denied' ? 'Location declined. Using Tempe.' :
          location === 'unavailable' ? 'Location unavailable. Using Tempe.' :
          location === 'pending' ? 'Waiting for location permission.' : 'Tempe · December 14'}
      </p>
      {reduced && <p className="sky-preview-note">Motion or data-saving preference: use the time slider.</p>}
      {!previewDependenciesReady && <p className="sky-preview-note">Reference controls are available. The shared sky renderer and astronomy are pending integration.</p>}
    </section>
  );
}
