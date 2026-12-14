import { describe, expect, it } from 'vitest';
import { assembleFragmentShader, fragmentShader, vertexShader } from '../../src/scripts/sky/glsl/index';
import { backingSize, skyUniforms } from '../../src/scripts/sky/renderer';
import { screenX, screenY, type SkyState } from '../../src/scripts/sky/types';

const state: SkyState = {
  sun: { altitudeDeg: 22.5, azimuthDeg: 110 },
  moon: { altitudeDeg: -9, azimuthDeg: 250, illuminatedFraction: 0.25, brightLimbAngleRad: 0.7 },
  weather: { cloud: 0.1, storm: 0.2, rain: 0.3, snow: 0.4, hail: 0.5 },
  dayFraction: 0.75, ink: 'dark',
};

describe('sky renderer reference mapping', () => {
  it('preserves the exact unclamped camera mapping', () => {
    expect(screenX(110)).toBeCloseTo(0.04);
    expect(screenX(180)).toBe(0.5);
    expect(screenX(250)).toBeCloseTo(0.96);
    expect(screenX(0)).toBeLessThan(0);
    expect(screenY(45)).toBe(1);
    expect(screenY(-9)).toBe(-0.2);
    expect(screenY(90)).toBe(2);
  });

  it('maps every scalar uniform in the approved reference', () => {
    expect(skyUniforms(state, 5, { flash: 0.8, x: 0.6, seed: 12 })).toEqual({
      T: 5, SA: 22.5, SX: screenX(110), SY: 0.5,
      MA: -9, MX: screenX(250), MY: -0.2,
      CL: 0.1, ST: 0.2, RN: 0.3, SN: 0.4, HL: 0.5,
      FL: 0.8, BX: 0.6, BS: 12, HR: 0.75,
    });
    expect(skyUniforms(state, 0).FL).toBe(0);
  });

  it('rounds CSS dimensions and caps DPR at two', () => {
    expect(backingSize(390, 844, 3)).toEqual([780, 1688]);
    expect(backingSize(390.4, 844.3, 1.5)).toEqual([586, 1266]);
    expect(backingSize(0, 0, 2)).toEqual([0, 0]);
    expect(backingSize(10, 20, 0)).toEqual([10, 20]);
  });
});

describe('shader assembly', () => {
  it('uses the reference vertex attribute and all uniform names', () => {
    expect(vertexShader).toContain('attribute vec2 a;');
    expect(fragmentShader).toContain('uniform vec2 R;uniform float T,SA,SX,SY,MA,MX,MY,CL,ST,RN,FL,BX,BS,HR,SN,HL;');
    expect(fragmentShader).toContain('col=1.-exp(-col*1.25);');
    expect(fragmentShader).toContain('(h1(gl_FragCoord.xy+T)-.5)/255.');
  });

  it('inserts declarations before main and composes bodies in order', () => {
    const shader = assembleFragmentShader({
      atmosphere: { declarations: '/* atmosphere helper */', body: '/* atmosphere body */' },
      stars: { body: '/* stars body */' },
      bodies: { body: '/* bodies body */' },
      clouds: { body: '/* clouds body */' },
      precipitation: { body: '/* precipitation body */' },
      lightning: { body: '/* lightning body */' },
    });
    const parts = ['/* atmosphere helper */', 'void main(){', '/* atmosphere body */',
      '/* stars body */', '/* bodies body */', '/* clouds body */',
      '/* precipitation body */', '/* lightning body */', 'col=1.-exp'];
    const positions = parts.map((part) => shader.indexOf(part));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});
