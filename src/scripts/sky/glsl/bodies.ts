/**
 * W6, issue #1545: celestial bodies, inserted inside the fragment main after
 * stars and before clouds. Inputs: R, SA, SX, SY, MA, MX, MY, ST; main locals
 * P, as, a, d, nt, col. Clouds reuse sc, ds and sv below.
 *
 * Reference disc radii are in units of viewport height (45 degrees of sky):
 * sun .0058, moon .0062, approximately half a degree across. All RGB values,
 * glare falloffs, storm attenuation and earthshine are reference constants.
 *
 * The reference hard-coded the Dec 14 crescent (.56). Derive the terminator
 * from solar/lunar elongation instead so it follows the actual date, using
 * the existing position uniforms (no additional uniforms). The tangent
 * towards the Sun also supplies the bright-limb direction in horizon
 * coordinates, including across the 0/360-degree azimuth seam.
 */
export const bodiesGLSL = /* glsl */ `
 vec2 S = vec2(SX * as, SY);
 float ds = distance(P, S), sr = .0058;
 vec3 sc = mix(vec3(1., .42, .14), vec3(1., .96, .88), smoothstep(-1., 22., a));
 float sv = smoothstep(-1.5, -.2, a) * (1. - ST * .9);
 // Increasing smoothstep edges are defined by GLSL; invert for a disc.
 col += sc * ((1. - smoothstep(sr * .8, sr, ds)) * 6.
           + exp(-ds * 40.) * 1.1 + exp(-ds * 8.) * .5) * sv;

 vec2 M = vec2(MX * as, MY), mp = P - M;
 float mr = .0062, dm = length(mp), e1 = 1.2 / R.y;
 // Invert screenX: azimuth = 180 + (x - .5) * 70 / .46.
 // A difference cancels the offsets. All trigonometry uses radians.
 float sunAlt = radians(SA), moonAlt = radians(MA);
 float azDelta = radians((SX - MX) * 70. / .46);
 float cosElongation = clamp(sin(sunAlt) * sin(moonAlt)
                       + cos(sunAlt) * cos(moonAlt) * cos(azDelta), -1., 1.);
 // Project the Sun onto the tangent plane at the Moon. Positive x is
 // increasing azimuth, positive y is increasing altitude.
 vec2 towardSun = vec2(cos(sunAlt) * sin(azDelta),
                       sin(sunAlt) * cos(moonAlt)
                       - cos(sunAlt) * sin(moonAlt) * cos(azDelta));
 float limbLength = length(towardSun);
 vec2 sd = limbLength > 1e-5 ? towardSun / limbLength : vec2(1., 0.);
 float mx = dot(mp, sd), my = dot(mp, vec2(-sd.y, sd.x));
 float inD = 1. - smoothstep(mr - e1, mr, dm);
 // Illuminated fraction is (1 - cosElongation) / 2. The projected
 // terminator is an ellipse; +1 is new, 0 is quarter, -1 is full.
 float term = cosElongation * sqrt(max(mr * mr - my * my, 0.));
 float lit = inD * smoothstep(term - e1, term + e1, mx);
 float mv = smoothstep(-1., 1., MA);
 col = mix(col, vec3(.97, .95, .88), lit * mv * mix(1., .55, d));
 col += (vec3(.5, .6, .8) * inD * (1. - lit) * .035
         + vec3(.7, .78, 1.) * exp(-dm * 30.) * .09) * mv * nt;
`;
