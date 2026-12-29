import { describe, expect, it } from 'vitest';
import {
  connectPreviewTheme, createPreviewCanvasLifecycle, advanceHour, formatHour, INITIAL_HOUR, INITIAL_SPEED, phaseLabel, PREVIEW_PLACE,
  previewFrame, previewClockLabel, previewSolarNoon, previewInstant, referenceSolarNoon, referenceFrame, sliderHour, SPEED_OPTIONS, THEME_OPTIONS, validPlace, WEATHER_OPTIONS, requestPreviewPlace, type PreviewLocationResult, type PreviewGeolocation,
} from '../../src/islands/skypreview.ts';

describe('living sky preview controls (w17)', () => {
  it('matches the reference defaults and selectable speeds and presets', () => {
    expect(INITIAL_HOUR).toBe(7.4);
    expect(INITIAL_SPEED).toBe(180);
    expect(SPEED_OPTIONS.map(([seconds]) => seconds)).toEqual([60, 180, 600]);
    expect(WEATHER_OPTIONS.map(([key]) => key)).toEqual(['auto', 'clear', 'cloudy', 'rain', 'storm', 'hail', 'snow']);
    expect(THEME_OPTIONS.map(([key]) => key)).toEqual(['device', 'light', 'dark']);
  });

  it('advances at each speed and wraps across midnight', () => {
    expect(advanceHour(7.4, .1, 60)).toBeCloseTo(7.44);
    expect(advanceHour(7.4, .1, 180)).toBeCloseTo(7.41333333);
    expect(advanceHour(7.4, .1, 600)).toBeCloseTo(7.404);
    expect(advanceHour(23.99, .1, 60)).toBeCloseTo(.03);
    expect(advanceHour(7.4, 20, 60)).toBeCloseTo(7.44);
    expect(advanceHour(7.4, -1, 60)).toBeCloseTo(7.4);
  });

  it('clamps scrubbing and formats minutes without showing 60 or 24 o’clock', () => {
    expect(sliderHour(-1)).toBe(0);
    expect(sliderHour(25)).toBe(24);
    expect(sliderHour(NaN)).toBe(INITIAL_HOUR);
    expect(formatHour(7.4)).toBe('7:24 AM');
    expect(formatHour(12)).toBe('12:00 PM');
    expect(formatHour(23.999)).toBe('12:00 AM');
    expect(formatHour(24)).toBe('12:00 AM');
  });

  it('labels twilight phases and prioritizes hail, then snow, then storm', () => {
    const clear = { cloud: 0, storm: 0, rain: 0, snow: 0, hail: 0 };
    expect(phaseLabel(1, clear, -19)).toBe('Night');
    expect(phaseLabel(5, clear, -15)).toBe('Astronomical twilight');
    expect(phaseLabel(5, clear, -8)).toBe('Nautical twilight');
    expect(phaseLabel(6, clear, -3)).toBe('Civil twilight, dawn');
    expect(phaseLabel(7, clear, 0)).toBe('Sunrise');
    expect(phaseLabel(12.37, clear, 25)).toBe('Solar noon');
    expect(phaseLabel(17, clear, 5)).toBe('Golden hour');
    // Civil noon controls morning/dusk labels even though solar noon is 12.37.
    expect(phaseLabel(12.2, clear, 5)).toBe('Golden hour');
    expect(phaseLabel(12.2, clear, -3)).toBe('Civil twilight, dusk');
    expect(phaseLabel(18, clear, 0)).toBe('Sunset');
    expect(phaseLabel(18, clear, -3)).toBe('Civil twilight, dusk');
    const mixed = { cloud: 1, storm: 1, rain: 1, snow: 1, hail: 1 };
    expect(phaseLabel(15, mixed, 20)).toBe('Afternoon · hail');
    expect(phaseLabel(15, { ...mixed, hail: 0 }, 20)).toBe('Afternoon · snow');
    expect(phaseLabel(15, { ...mixed, hail: 0, snow: 0 }, 20)).toBe('Afternoon · thunderstorm');
  });

  it('keeps the reference full-day weather continuous at midnight and peaks hail at 15.2', () => {
    expect(referenceFrame(0, 'auto', 'device').weather).toEqual(referenceFrame(24, 'auto', 'device').weather);
    expect(referenceFrame(15.2, 'auto', 'device').weather).toEqual({ cloud: 1, storm: 1, rain: 1, snow: 0, hail: 1 });
    expect(referenceFrame(13.6, 'auto', 'device').weather.cloud).toBeCloseTo(.725);
  });

  it('models the changed theme thresholds and storm ink in the temporary adapter', () => {
    const day = referenceFrame(12.37, 'clear', 'device');
    expect(referenceFrame(0, 'clear', 'light').sun.altitudeDeg).toBeCloseTo(day.sun.altitudeDeg);
    expect(referenceFrame(0, 'clear', 'light').dayFraction).toBeCloseTo(day.dayFraction);
    expect(referenceFrame(12.37, 'clear', 'light')).toEqual(day);
    const night = referenceFrame(0, 'clear', 'device');
    expect(referenceFrame(0, 'clear', 'dark')).toEqual(night);
    expect(referenceFrame(12.37, 'clear', 'dark').sun.altitudeDeg).toBeLessThan(-6);
    expect(referenceFrame(12.37, 'storm', 'device').ink).toBe('light');
    expect(day.ink).toBe('dark');
  });

  it('converts the reference date and civil hour without depending on the test machine zone', () => {
    expect(previewInstant(7.4).toISOString()).toBe('2026-12-14T14:24:00.000Z');
    expect(previewInstant(12, 'Asia/Kolkata').toISOString()).toBe('2026-12-14T06:30:00.000Z');
    expect(previewInstant(0, 'Pacific/Auckland').toISOString()).toBe('2026-12-13T11:00:00.000Z');
    expect(previewInstant(24)).toEqual(previewInstant(0));
  });

  it('keeps the selected weather and pins only the astronomical clock', () => {
    const atMidnight = previewFrame(0, 'auto', 'light');
    expect(atMidnight.weather.cloud).toBeCloseTo(.9);
    expect(atMidnight.weather.rain).toBeCloseTo(.8);
    expect(atMidnight.sun.altitudeDeg).toBeGreaterThan(6);
    expect(previewFrame(12, 'clear', 'dark').sun.altitudeDeg).toBeLessThan(-6);
  });

  it('shows the requested clock separately from the pinned sky clock', () => {
    const frame = referenceFrame(0, 'clear', 'light');
    expect(previewClockLabel(0, frame.dayFraction)).toBe('12:00 AM · sky at 12:22 PM');
    expect(previewClockLabel(7.4, 7.4 / 24)).toBe('7:24 AM');
    expect(previewClockLabel(24, 0)).toBe('12:00 AM');
  });

  it('uses the chosen civil zone and W1 transit for solar-noon labels', () => {
    const madrid = { latitudeDeg: 40.4168, longitudeDeg: -3.7038 };
    const zone = 'Europe/Madrid';
    expect(referenceSolarNoon(PREVIEW_PLACE, 'America/Phoenix')).toBe(12.37);
    expect(referenceSolarNoon(madrid, zone)).toBeGreaterThan(13);
    const transit = new Date('2026-12-14T12:30:00Z');
    const noon = previewSolarNoon(madrid, zone, (instant, place, timeZone) => {
      expect(instant.toISOString()).toBe('2026-12-14T11:00:00.000Z');
      expect(place).toEqual(madrid);
      expect(timeZone).toBe(zone);
      return { solarNoon: transit, sunset: null };
    });
    expect(noon).toBe(13.5);
    const clear = { cloud: 0, storm: 0, rain: 0, snow: 0, hail: 0 };
    expect(phaseLabel(13.5, clear, 24, noon)).toBe('Solar noon');
    expect(phaseLabel(12, clear, 24, noon)).toBe('Afternoon');
    expect(phaseLabel(.1, clear, 20, 23.8)).toBe('Solar noon');
  });

  it('accepts exact finite coordinates and rejects invalid positions', () => {
    expect(validPlace(33.4255123, -111.9401234)).toEqual({ latitudeDeg: 33.4255123, longitudeDeg: -111.9401234 });
    expect(validPlace(0, 0)).toEqual({ latitudeDeg: 0, longitudeDeg: 0 });
    expect(validPlace(91, 0)).toBeUndefined();
    expect(validPlace(0, 181)).toBeUndefined();
    expect(validPlace(NaN, 0)).toBeUndefined();
    expect(validPlace(0, Infinity)).toBeUndefined();
    expect(PREVIEW_PLACE.latitudeDeg).toBe(33.4255);
  });
});

describe('preview opt-in location (w17)', () => {
  it('calls the supplied source only when requested and keeps full precision', () => {
    const results: PreviewLocationResult[] = [];
    let calls = 0;
    const source: PreviewGeolocation = { getCurrentPosition(success, _failure, options) {
      calls += 1;
      expect(options).toEqual({ timeout: 10000, maximumAge: 0 });
      success({ coords: { latitude: 33.4255123, longitude: -111.9401234 } });
    } };
    expect(calls).toBe(0);
    requestPreviewPlace(source, result => results.push(result));
    expect(calls).toBe(1);
    expect(results).toEqual([{ status: 'on', place: { latitudeDeg: 33.4255123, longitudeDeg: -111.9401234 } }]);
  });

  it('handles denial, missing API, timeout, invalid coordinates, and synchronous failure', () => {
    const results: PreviewLocationResult[] = [];
    const collect = (result: PreviewLocationResult) => results.push(result);
    requestPreviewPlace(undefined, collect);
    requestPreviewPlace({ getCurrentPosition(_success, fail) { fail({ code: 1 }); } }, collect);
    requestPreviewPlace({ getCurrentPosition(_success, fail) { fail({ code: 3 }); } }, collect);
    requestPreviewPlace({ getCurrentPosition(success) {
      success({ coords: { latitude: 95, longitude: 0 } });
    } }, collect);
    requestPreviewPlace({ getCurrentPosition() { throw new Error('blocked'); } }, collect);
    expect(results).toEqual([
      { status: 'unavailable' }, { status: 'denied' }, { status: 'unavailable' },
      { status: 'unavailable' }, { status: 'unavailable' },
    ]);
  });

  it('does not apply a permission result after cancellation', () => {
    const results: PreviewLocationResult[] = [];
    let complete: Parameters<PreviewGeolocation['getCurrentPosition']>[0] | undefined;
    const cancel = requestPreviewPlace({ getCurrentPosition(success) { complete = success; } },
      result => results.push(result));
    cancel();
    complete?.({ coords: { latitude: 0, longitude: 0 } });
    expect(results).toEqual([]);
  });
});

describe('preview renderer ownership (w17)', () => {
  class Canvas extends EventTarget {
    removed = 0;
    remove() { this.removed += 1; }
  }

  it('ignores stale context loss and renderer callbacks after A is replaced by B', () => {
    const canvases: Canvas[] = [];
    const callbacks: (() => void)[] = [];
    const cleaned: Canvas[] = [];
    const lifecycle = createPreviewCanvasLifecycle(
      () => new Canvas(),
      canvas => { canvases.push(canvas); },
      (canvas, fallback) => {
        expect(canvases.at(-1)).toBe(canvas);
        callbacks.push(fallback);
        return () => { cleaned.push(canvas); };
      },
    );
    lifecycle.sync(false);
    const a = canvases[0]!;
    lifecycle.sync(true);
    expect(a.removed).toBe(1);
    expect(cleaned).toEqual([a]);
    lifecycle.sync(false);
    const b = canvases[1]!;
    a.dispatchEvent(new Event('webglcontextlost'));
    callbacks[0]!();
    expect(b.removed).toBe(0);
    expect(cleaned).toEqual([a]);
    lifecycle.sync(false);
    expect(canvases).toHaveLength(2);
    b.dispatchEvent(new Event('webglcontextlost'));
    expect(b.removed).toBe(1);
    expect(cleaned).toEqual([a, b]);
    lifecycle.sync(false);
    expect(canvases).toHaveLength(2);
    lifecycle.dispose();
    expect(cleaned).toEqual([a, b]);
  });

  it('cleans a synchronously rejected renderer and does not retain its callbacks', () => {
    const canvases: Canvas[] = [];
    let cleaned = 0;
    let starts = 0;
    const lifecycle = createPreviewCanvasLifecycle(
      () => new Canvas(),
      canvas => { canvases.push(canvas); },
      (_canvas, fallback) => {
        starts += 1;
        if (starts === 1) fallback();
        return () => { cleaned += 1; };
      },
    );
    lifecycle.sync(false);
    expect(canvases[0]!.removed).toBe(1);
    expect(cleaned).toBe(1);
    lifecycle.sync(false);
    const b = canvases[1]!;
    expect(b.removed).toBe(0);
    lifecycle.dispose();
    expect(b.removed).toBe(1);
    expect(cleaned).toBe(2);
    lifecycle.sync(false);
    expect(starts).toBe(2);
  });

  it('removes failed candidates when startup returns null or throws', () => {
    const canvases: Canvas[] = [];
    let attempts = 0;
    const lifecycle = createPreviewCanvasLifecycle(
      () => new Canvas(),
      canvas => { canvases.push(canvas); },
      () => {
        attempts += 1;
        if (attempts === 1) return null;
        throw new Error('WebGL failed');
      },
    );
    lifecycle.sync(false);
    lifecycle.sync(false);
    expect(canvases.map(canvas => canvas.removed)).toEqual([1, 1]);
    lifecycle.dispose();
  });

  it('handles a synchronous context-loss event before the disposer is returned', () => {
    const canvases: Canvas[] = [];
    let cleaned = 0;
    const lifecycle = createPreviewCanvasLifecycle(
      () => new Canvas(),
      canvas => { canvases.push(canvas); },
      canvas => {
        canvas.dispatchEvent(new Event('webglcontextlost'));
        return () => { cleaned += 1; };
      },
    );
    lifecycle.sync(false);
    expect(canvases[0]!.removed).toBe(1);
    expect(cleaned).toBe(1);
    lifecycle.sync(false);
    lifecycle.dispose();
    expect(canvases).toHaveLength(1);
    expect(cleaned).toBe(1);
  });
});

describe('preview playback eligibility (w17)', () => {
  class Canvas extends EventTarget {
    remove() {}
  }

  it('announces only a successfully started renderer and stops playback on context loss', () => {
    const canvases: Canvas[] = [];
    const states: boolean[] = [];
    let attempts = 0;
    const lifecycle = createPreviewCanvasLifecycle(
      () => new Canvas(),
      canvas => { canvases.push(canvas); },
      (_canvas, fallback) => {
        attempts += 1;
        if (attempts === 1) return null;
        if (attempts === 2) fallback();
        return () => {};
      },
      running => { states.push(running); },
    );
    lifecycle.sync(true);
    lifecycle.sync(false);
    lifecycle.sync(false);
    expect(states).toEqual([]);
    lifecycle.sync(false);
    expect(states).toEqual([true]);
    lifecycle.sync(true);
    expect(states).toEqual([true, false]);
    lifecycle.sync(false);
    expect(states).toEqual([true, false, true]);
    canvases.at(-1)!.dispatchEvent(new Event('webglcontextlost'));
    expect(states).toEqual([true, false, true, false]);
    lifecycle.sync(false);
    lifecycle.dispose();
    expect(states).toEqual([true, false, true, false]);
  });
});

describe('preview footer theme bridge (w17)', () => {
  const eventName = 'cueory:sky-theme-change';

  it('subscribes before connecting, validates choices and disposes both listeners exactly once', () => {
    const root = new EventTarget() as unknown as HTMLElement;
    const choices: string[] = [];
    let disconnects = 0;
    const emit = (choice: unknown) => root.dispatchEvent(new CustomEvent(eventName, { detail: choice }));
    const bridge = {
      SKY_THEME_CHANGE_EVENT: eventName,
      connectSkyThemePicker(target: HTMLElement) {
        expect(target).toBe(root);
        emit('dark');
        return () => { disconnects++; emit('light'); };
      },
    };
    const dispose = connectPreviewTheme(root, choice => choices.push(choice), bridge);
    emit('device');
    emit('invalid');
    root.dispatchEvent(new Event(eventName));
    emit('light');
    expect(choices).toEqual(['dark', 'device', 'light']);
    dispose();
    dispose();
    emit('dark');
    expect(choices).toEqual(['dark', 'device', 'light']);
    expect(disconnects).toBe(1);
    const disposeAgain = connectPreviewTheme(root, choice => choices.push(choice), bridge);
    emit('light');
    disposeAgain();
    expect(choices).toEqual(['dark', 'device', 'light', 'dark', 'light']);
    expect(disconnects).toBe(2);
  });

  it('starts pinned to a Light or Dark choice already saved in the footer', () => {
    const root = new EventTarget() as unknown as HTMLElement;
    const choices: string[] = [];
    const bridge = {
      SKY_THEME_CHANGE_EVENT: eventName,
      connectSkyThemePicker: () => () => {},
      readSkyThemeChoice: (target: HTMLElement) => {
        expect(target).toBe(root);
        return 'dark' as const;
      },
    };
    const dispose = connectPreviewTheme(root, choice => choices.push(choice), bridge);
    expect(choices).toEqual(['dark']);
    root.dispatchEvent(new CustomEvent(eventName, { detail: 'light' }));
    expect(choices).toEqual(['dark', 'light']);
    dispose();
  });

  it('does not leave a listener behind when the bridge is missing or fails to start', () => {
    const root = new EventTarget() as unknown as HTMLElement;
    const choices: string[] = [];
    const onChoice = (choice: string) => choices.push(choice);
    const emit = () => root.dispatchEvent(new CustomEvent(eventName, { detail: 'dark' }));
    connectPreviewTheme(root, onChoice)();
    emit();
    expect(choices).toEqual([]);
    expect(() => connectPreviewTheme(root, onChoice, {
      SKY_THEME_CHANGE_EVENT: eventName,
      connectSkyThemePicker() { throw new Error('start failed'); },
    })).toThrow('start failed');
    emit();
    expect(choices).toEqual([]);
  });
});
