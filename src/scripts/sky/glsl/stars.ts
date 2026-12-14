/**
 * W5: stellar field from the approved #1545 reference.
 * Compose after the atmosphere and before the bodies/clouds. The renderer owns
 * the highp precision, R (drawing-buffer size), T (animation seconds), HR
 * (day fraction), and the reference h1/h2 hash helpers.
 *
 * The 2.37-wide periodic field moves right (west) as HR increases; an entire
 * period elapses per day. Three grids use 38, 84 and 130 cells per sky height,
 * with occupancy 10%, 5% and 2.5%. The exponent biases most stars faint.
 * Warm/cool RGB endpoints are physical sky shader constants, not UI colors.
 * Visibility depends on solar altitude a (degrees), not the animation clock.
 */
export const starsGLSL = `
vec3 stars(vec2 uv, float as, float a) {
  vec3 acc = vec3(0.);
  float px = max(1. / R.y, 1. / 1500.);
  for (int l = 0; l < 3; l++) {
    float fl = float(l), sc = 38. + fl * 46., N = floor(2.37 * as * sc + .5);
    vec2 q = vec2(fract(uv.x / 2.37 - HR) * N, uv.y * sc);
    vec2 id = floor(q) + fl * 91., f = fract(q);
    if (h1(id + fl * 7.3) > 1. - .1 / pow(2., fl)) {
      vec2 o = .12 + .76 * h2(id + 3.1);
      float b = pow(h1(id + 9.7), 5. + fl * 2.) * (1.7 - fl * .5) + .03;
      float dd = length((f - o) * vec2(2.37 * as / N, 1. / sc));
      float core = exp(-dd * dd / (px * px * (.6 + b * 1.8)));
      vec3 c = mix(mix(vec3(1., .74, .52), vec3(.7, .8, 1.), h1(id + 5.5)), vec3(1.), .5);
      float p1 = h1(id + 1.3) * 6.283, p2 = h1(id + 2.9) * 6.283;
      float f1 = 5. + h1(id + 4.1) * 8., f2 = .9 + h1(id + 6.7) * 2.6;
      float amp = .1 + .55 * exp(-uv.y * 4.);
      float sci = 1. + amp * sin(T * f1 + p1) * sin(T * f2 + p2) + amp * .35 * sin(T * f1 * 1.73 + p2);
      float vis = smoothstep(0., 2., (-5. - a) - (1. - clamp(b, 0., 1.)) * 11.);
      acc += c * core * b * 2.4 * sci * vis * exp(-.03 / (uv.y + .03));
    }
  }
  return acc;
}
`;
