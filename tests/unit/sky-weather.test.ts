import { describe, expect, it } from 'vitest';
import { fairWeather, previewWeather, type WeatherPreset } from '../../src/scripts/sky/weather';
import type { Weather } from '../../src/scripts/sky/types';

const channels = ({ cloud, storm, rain, snow, hail }: Weather) => [cloud, storm, rain, snow, hail];

describe('sky preview weather (w11)', () => {
  it('matches the reference at every 0.01-hour slider step, including all keyframes', () => {
    const reference = [
      [0,.9,.5,.8],[1.5,.8,.3,.3],[3,.2],[5,.15],[7,.32],[9,.28],[11,.42],[13,.6],
      [14.2,.85,.6],[14.8,1,1,1],[15.2,1,1,1,0,1],[15.6,1,1,1],[16.3,.9,.8,.6],
      [17,.55,.2],[18,.42],[20,.2],[21.5,.75,.1],[23,.9,.4,.3],[24,.9,.5,.8],
    ];
    for (let n = 0; n <= 2400; n++) {
      const hour = n / 100;
      const i = reference.findIndex((b, index) => index > 0 && hour <= b[0]);
      const a = reference[i - 1], b = reference[i];
      const f = (hour - a[0]) / (b[0] - a[0]);
      const s = f * f * (3 - 2 * f);
      const expected = [1,2,3,4,5].map(j => (a[j] || 0) + ((b[j] || 0) - (a[j] || 0)) * s);
      expect(channels(previewWeather(hour))).toEqual(expected);
    }
  });

  it('preserves all constant presets throughout the day', () => {
    const expected: Record<Exclude<WeatherPreset, 'auto'>, number[]> = {
      clear: [0,0,0,0,0], cloudy: [.6,.1,0,0,0], rain: [1,.5,.85,0,0],
      storm: [1,1,1,0,0], hail: [1,1,.5,0,1], snow: [1,.3,0,1,0],
    };
    for (const preset of Object.keys(expected) as (keyof typeof expected)[]) {
      for (const hour of [0, 3.75, 12, 15.2, 23.99, 24]) {
        expect(channels(previewWeather(hour, preset))).toEqual(expected[preset]);
      }
    }
  });

  it('uses cubic easing at a quarter of an interval and defaults omitted channels to zero', () => {
    expect(previewWeather(3.5).cloud).toBeCloseTo(.2 + (.15 - .2) * .15625, 12);
    expect(previewWeather(3.5)).toMatchObject({ storm: 0, rain: 0, snow: 0, hail: 0 });
    expect(previewWeather(15.2).hail).toBe(1);
    expect(previewWeather(15.6).hail).toBe(0);
  });

  it('has identical midnight endpoints and clamps out-of-range slider hours', () => {
    expect(previewWeather(0)).toEqual(previewWeather(24));
    expect(previewWeather(-1)).toEqual(previewWeather(0));
    expect(previewWeather(25)).toEqual(previewWeather(24));
  });
});

describe('date-seeded fair weather', () => {
  it('is deterministic, bounded and never produces storms or precipitation', () => {
    for (let day = 0; day < 365; day++) {
      for (const hour of [0, 6, 12, 18, 23]) {
        const date = new Date(2026, 0, 1 + day, hour, 30);
        const weather = fairWeather(date);
        expect(weather).toEqual(fairWeather(new Date(date.getTime())));
        expect(weather.cloud).toBeGreaterThanOrEqual(.12);
        expect(weather.cloud).toBeLessThanOrEqual(.42);
        expect(channels(weather).slice(1)).toEqual([0, 0, 0, 0]);
      }
    }
  });

  it('changes across dates and within the day', () => {
    const noon = fairWeather(new Date(2026, 11, 14, 12));
    expect(noon).not.toEqual(fairWeather(new Date(2026, 11, 15, 12)));
    expect(noon).not.toEqual(fairWeather(new Date(2026, 11, 14, 6)));
  });

  it('changes slowly between civil-time keyframes and remains continuous at midnight', () => {
    for (const month of [0, 2, 6, 10, 11]) {
      const before = fairWeather(new Date(2026, month, 14, 23, 59, 59, 999)).cloud;
      const after = fairWeather(new Date(2026, month, 15)).cloud;
      expect(before).toBeCloseTo(after, 9);
      const a = fairWeather(new Date(2026, month, 14, 13)).cloud;
      const b = fairWeather(new Date(2026, month, 14, 13, 1)).cloud;
      expect(Math.abs(a - b)).toBeLessThan(.002);
    }
  });
});
