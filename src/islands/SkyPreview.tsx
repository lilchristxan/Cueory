// w17 — preview controls only. No storage writes, no external weather requests.
import { useEffect, useRef, useState } from 'react';
import {
  advanceHour, formatHour, INITIAL_HOUR, INITIAL_SPEED, phaseLabel, PREVIEW_PLACE,
  referenceFrame, sliderHour, SPEED_OPTIONS, THEME_OPTIONS, validPlace, WEATHER_OPTIONS,
  type PreviewSpeed, type PreviewTheme, type PreviewWeather,
} from './skypreview';

export default function SkyPreview() {
  const [hour, setHour] = useState(INITIAL_HOUR);
  const [speed, setSpeed] = useState<PreviewSpeed>(INITIAL_SPEED);
  const [weather, setWeather] = useState<PreviewWeather>('auto');
  const [theme, setTheme] = useState<PreviewTheme>('device');
  const [playing, setPlaying] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [phone, setPhone] = useState(false);
  const [place, setPlace] = useState(PREVIEW_PLACE);
  const [location, setLocation] = useState<'off' | 'pending' | 'on' | 'denied' | 'unavailable'>('off');
  const locationGeneration = useRef(0);
  const frame = referenceFrame(hour, weather, theme, place);
  const phase = phaseLabel(frame.dayFraction * 24, frame.weather, frame.sun.altitudeDeg);
  const altitude = Math.round(frame.sun.altitudeDeg);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setReduced(media.matches);
      if (media.matches) setPlaying(false);
    };
    sync();
    if (!media.matches) setPlaying(true);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!playing || reduced) return;
    let id = 0;
    let last: number | undefined;
    const tick = (now: number) => {
      if (last === undefined) last = now;
      if (now - last >= 1000 / 30) {
        const elapsed = (now - last) / 1000;
        last = now;
        if (!document.hidden) setHour(previous => advanceHour(previous, elapsed, speed));
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, reduced, speed]);

  // Keep palette changes local to this preview visit (not the visitor's saved footer theme).
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute('data-theme');
    return () => {
      if (previous === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', previous);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = frame.ink === 'light' ? 'dark' : 'light';
    const stage = document.getElementById('sky-preview-stage');
    if (stage) {
      stage.dataset.skyInk = frame.ink;
      stage.dataset.phone = String(phone);
    }
  }, [frame.ink, phone]);

  useEffect(() => () => { locationGeneration.current += 1; }, []);

  function toggleLocation() {
    const generation = ++locationGeneration.current;
    if (location === 'on' || location === 'pending') {
      setPlace(PREVIEW_PLACE);
      setLocation('off');
      return;
    }
    if (!navigator.geolocation) {
      setLocation('unavailable');
      return;
    }
    setLocation('pending');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (locationGeneration.current !== generation) return;
        const exact = validPlace(coords.latitude, coords.longitude);
        if (!exact) {
          setLocation('unavailable');
          return;
        }
        setPlace(exact);
        setLocation('on');
      },
      (error) => {
        if (locationGeneration.current !== generation) return;
        setLocation(error.code === 1 ? 'denied' : 'unavailable');
      },
      { timeout: 10000, maximumAge: 0 },
    );
  }

  return (
    <section className="sky-preview-controls" aria-labelledby="sky-preview-heading">
      <h2 id="sky-preview-heading" className="display">The living sky, over one full day</h2>
      <p className="sky-preview-clock">
        <strong>{formatHour(hour)}</strong>{' · '}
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
        <button type="button" aria-pressed={location === 'on' || location === 'pending'} onClick={toggleLocation}>
          {location === 'on' ? 'Turn off location' : location === 'pending' ? 'Cancel location' : 'Turn on location'}
        </button>
      </div>
      <p role="status" className="sky-preview-note">
        {location === 'on' ? 'Location enabled for this preview only.' :
          location === 'denied' ? 'Location declined. Using Tempe.' :
          location === 'unavailable' ? 'Location unavailable. Using Tempe.' :
          location === 'pending' ? 'Waiting for location permission.' : 'Tempe · December 14'}
      </p>
      {reduced && <p className="sky-preview-note">Reduced motion: use the time slider.</p>}
      <p className="sky-preview-note">Reference controls are available. The shared sky renderer and astronomy are pending integration.</p>
    </section>
  );
}
