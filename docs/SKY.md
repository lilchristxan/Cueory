# Living sky on the home page

Implementation contract and tuning guide for [#1545](https://github.com/lilchristxan/Cueory/issues/1545).
Christian's [Dec 14 update](https://github.com/lilchristxan/Cueory/issues/1545#issuecomment-7705535552)
takes precedence over the embedded reference where they differ. This is the approved target, not a claim that
all packages are already deployed.

## What the visitor sees

- Only the home page replaces draped silk with a fixed, decorative sky. Other pages retain their existing
  backgrounds. UI, wordmark, cards, panels and controls retain their brand tokens.
- D-pending: one more page: the course library (`/courses`) mounts the same sky. Its cards stay on solid surface panels;
  lessons, quizzes and every other study screen stay plain.
- By default, use the actual instant and a representative place from the local IANA time zone. Fair weather
  varies slowly with a deterministic date seed. No location prompt or weather request on page load.
- Light: real sky if the sun is above 6°; otherwise today's solar noon at the visitor's place.
- Dark: real sky if the sun is below −6°; otherwise today's sunset + 90 minutes, with the real moon at that instant.
- Sky ink is light (Evening) if solar altitude is below 4° or storm intensity exceeds 0.6, dark (Daytime) otherwise.
  The approved visual transition is 1.2 seconds. For accessibility, the w16/w19 integration approach swaps matched
  text and backplate atomically and cross-fades decorative artwork only, with no fade under reduced motion.
  Verify the integrated page and widget at 4.5:1, including intermediate frames. Theme pinning and ink selection
  are different rules.
- Use eight still CSS gradients before first paint and instead of the canvas for reduced motion, Save-Data,
  unavailable WebGL or context loss. No animation in those fallback modes. Before client state arrives, the
  initial CSS day/night gradient follows the ordinary device or explicit theme; static HTML cannot determine
  the visitor's exact astronomical time without client JavaScript. Keep that first paint legible, including
  when JavaScript is disabled.

## Contrast-safe home surfaces

The w16/w19 integration approach is a home-only exception to the standard frosted-panel opacity. Use at least
90% Ivory (Daytime) or Walnut (Evening) backing for exposed readable text and existing veil surfaces, including
the future widget. W19's [full-gamut proof](https://github.com/lilchristxan/Cueory/pull/1564) bounds secondary
text at 3.54:1 / 3.43:1 with the ordinary 74% Ivory / 78% Walnut veils, versus 5.30:1 / 5.06:1 with 90% backing.
Values are Daytime / Evening respectively. These are conservative analytical bounds, not deployed-site measurements.

Activate backing on the server-rendered home marker `body[data-living-sky]` before `data-sky-ink` is set
and retain it after state arrives. Use the ordinary matched palette until the first SkyState. Cap the Evening
Explore hover/focus glint at 25% peak opacity on the home sky, including before client state; the nested-panel
analytical bound is 5.65:1 (w16's isolated Chromium sample: 5.62:1). Preserve visible focus, the existing
rise-only entrance for readable groups, and all non-home styles. See [w16](https://github.com/lilchristxan/Cueory/pull/1560).
Do not reduce these protections when tuning the sky. Verify actual mounted text, first paint with scripts disabled,
both inks, widget and hover/focus transitions in the integrated browser suite before release.

## Geometry and rendering

The shared contract belongs in `src/scripts/sky/types.ts`. `Body` uses altitude and azimuth in degrees; `Moon`
adds illuminated fraction (0–1) and bright-limb angle in radians. `Weather` has cloud, storm, rain, snow and hail
(each 0–1). `SkyState` includes the sun, moon, weather, dayFraction and ink. Keep those types and names unchanged.

Look south, east on the left. Map azimuth 110° / 180° / 250° to x = 0.04 / 0.5 / 0.96, and altitude 0° / 45° to
y = 0 / 1. In the reference this is x = 0.5 + ((azimuthDeg - 180) / 70) * 0.46 and y = altitudeDeg / 45.
Do not clamp off-screen bodies to the viewport. Aspect-correct distances with width / height. The intended sun
and moon diameter is 0.53°; the reference's normalized radii are 0.0058 and 0.0062 respectively. The demo's fixed
lunar terminator (0.56) is not the production lunar phase: use real illumination and bright-limb direction.

The fragment uniforms are exactly `R T SA SX SY MA MX MY CL ST RN SN HL FL BX BS HR`. R is physical
canvas size, T is animation time in seconds, HR is local day fraction; SA/MA are altitude in degrees, SX/SY and
MX/MY are normalized screen positions. CL/ST/RN/SN/HL are weather strengths, FL/BX/BS are lightning values.
Do not silently add a uniform or repurpose one to pass lunar phase. If the agreed contract cannot represent the
real lunar phase, surface that integration issue to the chief before changing it.

Render in reference order: atmosphere (including twilight glow, Belt of Venus and Earth's shadow), stars,
sun and moon, clouds, rain, snow, hail, lightning, tone map `1 - exp(-col * 1.25)`, then dithering. Keep the
reference appearance and numerical constants in the shader modules, including the perspective cloud factor
`1 / (uv.y + 0.22)`, star drift wrapping at midnight, independent twinkle and magnitude-dependent twilight
visibility. Equivalent rewrites may remove undefined GLSL behavior without altering intended appearance.
Use a device-pixel-ratio cap of 2 and a 30 fps cap, pause when the tab is hidden, and handle context loss.
No thunder audio in production.

## Where to tune and verify

| Area | Owner modules | Check |
| --- | --- | --- |
| Astronomy | `sun.ts`, `moon.ts`, `place.ts`, `zones.ts` | Published solar values within 0.3° and 2 minutes across six cities/dates; lunar position within 1° and illumination within 3%. |
| Appearance | `atmosphere.ts`, `stars.ts`, `bodies.ts`, `clouds.ts`, `precipitation.ts`, `lightning.ts` under `glsl/` | Compare against the full source in #1545, not screenshot colors alone. |
| Weather and timing | `weather.ts`, `lightning.ts`, `state.ts`, `renderer.ts` | Reference keyframes with smoothstep interpolation; seeded fair weather and lightning; conditional theme pins; caps and visibility lifecycle. |
| Fallback and ink | `fallback.ts`, `src/styles/sky.css`, `src/styles/tokens.css`, `src/scripts/skyink.ts` | Still gradients, both inks and 4.5:1 worst-case contrast, including widget and fallback. |
| Mount and hero | `SkyBackground.astro`, `skymount.ts`, `HomeHero.astro` | Home-only fixed layer, no horizontal scroll, keyboard and touch at 390×844, 820×1180 and 1440×900. |

Paths for the plain sky modules are relative to `src/scripts/sky/`; component paths are under `src/components/`,
and `skymount.ts` is in `src/scripts/`. The shader index and renderer are w10's integration surface.
Keep the hero circular mask opaque through R, 55% at 1.07R and clear at 1.2R. Add the platform ellipse:
radii 1.25R × 0.62R, centered at (cx, cy + 0.92R), opaque to 50%, 50% opacity at 72% and clear at 100%;
compose by addition. The platform must continue beneath the “start with what you need” bar.

For visual checks use the locked `/preview/sky` page (never present in production), Tempe on Dec 14 as the
reference fixture, initial 7:24 AM, 0–24 hour slider with 0.01-hour increments, play/pause and speeds of one
day per 60, 180 or 600 seconds. Compare clear, cloudy, rain, thunderstorm, hail, snow and full-day presets,
including twilight transitions; exercise the updated location toggle and theme menu. Tune in the owner
module, add a regression test, and keep reference constants and the shared contract intact. Run
`npm run verify` and require CI, preview and Codex to pass before merging.

## Location and live weather (release gated)

The location button and live weather are behind a config switch, default off, until Christian approves
the privacy wording and the sensitive changes. Use one shared default-off switch in `src/config/site.ts` for
home, preview, widget and weather integration; coordinate its export with the package owners and fail closed
until it exists. Never edit `/privacy` in a sky package.
Only a visitor's tap on the widget may call `navigator.geolocation.getCurrentPosition`. On grant, use exact
coordinates for astronomy in page memory only. Denial or unavailable location retains the invitation,
with no nagging. Do not store coordinates or use IP location.

With permission and the feature enabled, the browser calls only the same-origin
`GET /api/sky?lat=..&lon=..` with coordinates rounded to 0.1°. The Worker must validate input, rate-limit
per IP, cache per rounded cell for 10 minutes, log no coordinates, and store no personal/location data.
Its response contains only `{ city, tempF, tempC, code, cloud, isDay }`. The source must be free, keyless
and explicitly permit Cueory's use; w22 must cite official terms and docs and stop if none qualifies.
W23 maps the source codes to Weather, refreshes every 10 minutes and silently falls back to fair weather
on failure. No direct third-party browser calls. With location off, show fair weather and no temperature.

The frosted widget mirrors the Ko-fi pill on desktop and sits at the top-right of the halo on phones.
Show local date/time (updated each minute), own SVG condition icon, temperature (°F for US locales, °C
elsewhere), condition and city when available. The invitation is a real button with a pin and Christian's
exact wording: “See your live sky” / “Turn on location”. Maintain visible focus, 44 px minimum target and
4.5:1 text contrast in both inks, including over the worst-case sky. A Worker route, deployment or
`public/_headers` (geolocation=(self)) change must have the `needs-christian` label and wait for Christian.
No provider or release approval is asserted by this document.
