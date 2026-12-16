/**
 * w8 / #1545: precipitation pass, after clouds and before lightning/tone mapping.
 * Insert inside fragment main(), where col, uv, P and d are already defined.
 * Uses the reference's T, RN, SN, HL uniforms and shared h1/h2 hash functions.
 * All numeric and RGB constants are from the approved sky reference.
 * uv is normalized; P.x is aspect-corrected and d is daylight intensity.
 */
export const precipitationGLSL = /* glsl */ `
{
  // Two slanted rain layers: density, fall speed and opacity increase with depth.
  for (int L = 0; L < 2; L++) {
    float fl = float(L);
    vec2 q = vec2(P.x * (70. + fl * 45.) + uv.y * (10. + fl * 6.),
                  uv.y * (3. + fl) + T * (2.6 + fl * 1.4));
    float id = floor(q.x);
    float r = h1(vec2(id, fl + 1.));
    float y = fract(q.y + r * 9.);
    float fx = fract(q.x);
    float sk = step(.45, r) * smoothstep(0., .15, y)
             * (1. - smoothstep(.15, .3, y))
             * (1. - smoothstep(0., .25, abs(fx - .5) * 2.));
    col = mix(col, vec3(.78, .82, .9) * (d * .8 + .32), sk * RN * (.28 + fl * .12));
  }
  col = mix(col, vec3(.5, .53, .58) * (d + .1), RN * .22);

  // Three snow layers: different flake scales, fall speeds and lateral sway.
  for (int L = 0; L < 3; L++) {
    float fl = float(L);
    float s = 13. + fl * 9.;
    vec2 q = vec2(P.x * s + sin(uv.y * 3. + T * .6 + fl * 2.) * .35 + fl * 5.,
                  uv.y * s + T * (1. + fl * .45));
    vec2 id = floor(q);
    vec2 f = fract(q);
    float r = h1(id + fl * 13.);
    vec2 o = .22 + .56 * h2(id + 1.7);
    // Equivalent to the intended reversed smoothstep in the reference, with
    // ordered edges (GLSL ES leaves reversed smoothstep undefined).
    col = mix(col, vec3(.95, .97, 1.) * (d * .8 + .28),
              (1. - smoothstep(0., .05 + .07 * r, length(f - o)))
              * step(.4, r) * SN * (.95 - fl * .2));
  }
  col = mix(col, vec3(.74, .77, .82) * (d + .13), SN * .28);

  // Fast, sparse hailstones; no separate haze in the reference.
  {
    vec2 q = vec2(P.x * 95. + uv.y * 9., uv.y * 30. + T * 16.);
    vec2 id = floor(q);
    vec2 f = fract(q);
    col = mix(col, vec3(.94, .96, 1.) * (d * .75 + .32),
              (1. - smoothstep(.14, .3, length((f - .5) * vec2(1., .8))))
              * step(.9, h1(id)) * HL);
  }
}
`;
