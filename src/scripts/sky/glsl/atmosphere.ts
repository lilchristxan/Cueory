/**
 * Main-body GLSL chunk from the approved living-sky reference (#1545, w4).
 * Insert after uv and a (= SA) are declared, before stars and celestial bodies.
 * SX is the existing normalized sun-x uniform. d, nt, glow and col remain
 * in scope for the following chunks. Colors are the reference's pre-tone-map
 * RGB constants, not component palette tokens; tone mapping is done once by
 * the renderer after all layers.
 */
export const atmosphereGLSL = /* glsl */ `
  // Daylight, civil-to-astronomical twilight and night weighting (degrees).
  float d = smoothstep(-3., 12., a);
  float civ = smoothstep(-18., -3., a);
  float nt = 1. - smoothstep(-18., -7., a);
  float glowOffset = (a + 1.5) / 6.5;
  float glow = exp(-glowOffset * glowOffset);

  // Night, twilight and daylight colors, horizon to zenith.
  vec3 zen = mix(vec3(.004, .006, .016), vec3(.045, .085, .24), civ);
  zen = mix(zen, vec3(.12, .34, .78), d);
  vec3 hor = mix(vec3(.012, .016, .032), vec3(.16, .2, .36), civ);
  hor = mix(hor, vec3(.60, .77, .95), d);
  vec3 col = mix(hor, zen, pow(clamp(uv.y, 0., 1.), .5));

  // Warm twilight glow follows the sun horizontally and decays upward.
  float dx = abs(uv.x - SX);
  vec3 gc = mix(vec3(1., .36, .12), vec3(1., .72, .36), smoothstep(0., .25, uv.y));
  col += gc * glow * exp(-dx * dx * 5.) * exp(-uv.y * 3.2) * .95
       + vec3(1., .55, .3) * glow * exp(-uv.y * 6.) * .22;

  // Antisolar Belt of Venus and Earth's shadow near the horizon.
  float antiOffset = (a + 3.) / 3.;
  float anti = smoothstep(.45, .95, dx) * exp(-antiOffset * antiOffset);
  float beltOffset = (uv.y - .16) / .07;
  col = mix(col, vec3(.62, .42, .5), anti * exp(-beltOffset * beltOffset) * .45);
  col = mix(col, vec3(.14, .17, .3), anti * (1. - smoothstep(0., .1, uv.y)) * .5);
`;
