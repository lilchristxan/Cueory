# cueory brand guide

**Brand v1.0 (D-55).** The full specification is Christian's
[`brand-source/v1.0/Cueory_Brand_Guide.md`](../brand-source/v1.0/Cueory_Brand_Guide.md). It wins over this summary and
over everything in `brand-source/legacy/` (the earlier spec, traced banner and geometry master, kept for history only).
Colors are applied in `src/styles/tokens.css`. The logo is shown by `src/components/Wordmark.astro`.

## Identity
- **Brand name:** Cueory (the logo is always lowercase: "cueory"). In prose the name is "Cueory"; in lowercase-styled
  UI (headlines, buttons, menus, page titles) it is "cueory", matching the wordmark (D-47).
- **Motto (exact, always lowercase):** `by nursing students, for nursing students.`
- **Product description:** Nursing school is hard enough. Cueory makes studying simpler.
- **Use:** website, app, social, and all brand materials.

## Logo
- **The logo is Christian's PNG artwork**, approved 2026-10-31: the custom serif wordmark "cueory", a water-drop end on
  the **c**, and a small half-filled **cruet** above the c and u. Three families (guide §3.4):
  - the **full logo** (wordmark and cruet), the main identifier;
  - the **emblem** (water-drop c and cruet), for compact places;
  - the **cruet alone**, a small supporting mark, never the only identifier.
- **Never** retype it in a font, trace it into an SVG, redraw the c, move or resize the cruet, stretch it, or add a
  gradient, shadow, embossing, outline, texture or any other color (guide §3.6 and §2.4).
- **Sources:** `brand-source/v1.0/` holds every file Christian supplied, unchanged: the guide, the PNGs and his
  Photoshop working file for the emblem. `manifest.json` records each file's checksum.
- **Web copies:** `public/brand/v1/` holds copies built from them by `node scripts/build-brand-v1.mjs`:
  - the full logo and the emblem, in Espresso and in Ivory, on transparent backgrounds, cropped to the artwork, at a
    few widths;
  - the cruet alone (`cruet-light-*` and `cruet-dark-*`, 32, 64 and 128px wide), the same way (Task 138);
  - browser and home-screen icons (the emblem on Ivory).

  The script never redraws anything. It reads how much ink covers each pixel and writes that ink in one exact brand
  color, so the logo sits on silk without a box, and the cruet's empty top half stays empty.
- **Same drawing in both palettes (guide §4.5).** The full logo and the emblem use the light file's drawing in both
  palettes. The dark files are the same drawings (the script checks the overlap), but the full logo's dark file has
  stair-stepped edges and the emblem's dark file is only 348px wide.
- **The cruet alone (Task 138).** Its files draw it only about 135px wide, so no copy is wider than 128px and nothing is
  scaled up. Its dark file is a coarser drawing (one thick handle, a striped neck), so both palettes use the light
  file's drawing, which the script checks against the cruet in the approved emblem. It is used in one place: pillo's
  game mark on /play (`src/components/PilloTitle.astro`), at the top right of the name "pillo" set in Bodoni Moda, as
  in Christian's approved mockup. It is a supporting mark next to the name, never the only identifier: the name is
  the text and the cruet is decorative (empty alt text).
- **Tests:** `tests/unit/brand.test.ts` fails if a source or web copy changes without rebuilding, or if any pixel
  drifts from the exact colors.
- **Sizes (guide §3.5):**
  - Full logo: 240px wide in the header on screens 640px and wider, and 240–320px in the home hero.
  - On phones the header shows the emblem: 240px plus the two corner buttons would not fit.
  - Study screens show the emblem, 36px wide (guide §6.1: small, unobtrusive branding during study).
  - Clear space: at least 0.25 × the height of the letter c on every side.
- **Palettes:** Espresso art on the Daytime palette, Ivory art on the Evening palette. Both images are in the page,
  and CSS shows the one that matches. Printing uses the Espresso art.

## Typography
- **Logo:** the artwork above. Bodoni Moda Medium is only a reference for its letter style (guide §5.1).
- **Body text, UI, buttons, and headings on study screens:** Lato, regular and bold (Christian, 2026-11-01; replaces
  Inter from guide §5.2). Self-hosted Latin files in `public/fonts/`, SIL Open Font License. Live-text motto: Lato Bold.
- **Line spacing:** at least 1.5 for every text style set in Lato (Christian, 2026-11-01).
- **Marketing headings:** Bodoni Moda Medium (D-41). **Accent lines** under them (for example "cueory makes studying
  simpler.") are plain upright Lato in Bronze, never italic or script (Christian, 2026-11-01: the italic serif was hard to
  read). The fonts are self-hosted Latin
  files in `public/fonts/`, under the SIL Open Font License. Serif is for the logo and selected editorial emphasis
  only (guide §5.3).

## Daytime (light) palette
| Role | Name | HEX |
| --- | --- | --- |
| Page background | Ivory | `#F9F5EF` |
| Card / surface | Linen | `#EADCCF` |
| Decorative / soft fill | Taupe | `#D3B7A1` |
| Accents / highlights (not small text) | Mocha | `#8B6F5B` |
| Primary text / logo / buttons | Espresso | `#3E2C23` |
| Secondary text / icons | Bronze | `#6B5243` |

## Evening (dark) palette
| Role | Name | HEX |
| --- | --- | --- |
| Page background | Charcoal | `#1C1917` |
| Card / surface | Walnut | `#3A2D24` |
| Accents / highlights (not text) | Bronze | `#6B5243` |
| Secondary text / UI | Sand | `#CBB8A4` |
| Primary text / logo | Ivory | `#F9F5EF` |

## Copper accent (both themes)
Added 18 Nov 2026 by Christian's decision, to match the redesign renderings. Use only for copper buttons, pills and
accents; never for body text or backgrounds of reading areas. Not part of brand guide v1.0, which is unchanged.

| Role | Name | HEX |
| --- | --- | --- |
| Gradient edges | Copper Deep | `#B87348` |
| Gradient body | Copper | `#D9976A` |
| Soft highlight | Copper Glow | `#F6D3AE` |
| Light sweep | Copper Shine | `#FFF0DE` |

Text on copper is Charcoal `#1C1917`: 4.65:1 on Copper Deep, 7.15:1 on Copper, 12.36:1 on Copper Glow, 15.63:1 on Copper
Shine. Ivory and Espresso fail 4.5:1 on the deeper stops, so they are not used on copper.

## Game accents
Added 20 Nov 2026 by Christian's decision for the daily games rebrand. Teal is for piccline only. Dim is for the unlit board cells on the old vialo dark icon (the game is now called wordpill; its ids and CSS keep the name vialo).

| Role | Name | Daytime HEX | Evening HEX | Notes |
| --- | --- | --- | --- | --- |
| Piccline accent | Teal / Teal Light | `#2F7A78` | `#4FB3AE` | piccline only; cursive wordmark and board loop |
| Vialo unlit cell | Dim | `#5A463A` | `#5A463A` | unlit cells on vialo dark icon tile |
| Letter in place | Dark Green | `#0E5A3D` | `#3F8A68` | game marks only; light step `#3F8A68` / `#52A781`, deep step `#053321` / `#0E5A3D` |
| Letter elsewhere | Oxblood | `#6E2019` | `#A0413A` | game marks only; light step `#A0413A` / `#C25951`, deep step `#4A100D` / `#6E2019` |

Dark Green and Oxblood (D-184) mark a letter on a game board and on that game's letter keys, and nothing else: never
text, buttons or backgrounds on marketing or study screens. Christian chose them on the canvas on 20 Nov 2026 and
picked the vialo board and its raised keys that use them on 23 Nov 2026. A marked key keeps the Daytime values in
Evening and carries a white letter, so the letter stays at least 5:1 in both palettes. Colour is never the only mark:
each state also has its own finish and its own name for screen readers.

Fonts: Sacramento (SIL Open Font License) is used for the piccline wordmark outlines only (notice in `public/fonts/sacramento-OFL.txt`).

**Retired (guide §4.3):** Espresso `#3F2E24`, Charcoal `#1B1715` and Evening Ivory `#EFE6DA` from the earlier board. A
test fails if they come back.

Headings and sub-headings are centred, except inside reading text, editors, tables and dense grids.

## Marketing look (D-41)
This covers the marketing pages only: home, support, the legal pages and 404. Study screens stay plain.
- **Mood:** quiet luxury, editorial, calm (guide §6.1). Wide margins, one focal element per section, few simultaneous
  visual cues, no clutter.
- **Home hero (D-46, D-55):** full first screen, centered, top to bottom:
  1. the logo;
  2. the Bodoni headline "nursing school is hard enough." on one line at every width;
  3. the accent line "cueory makes studying simpler." (plain Lato);
  4. one glassy pill button, "create your free account".

  The embossed logo is gone (forbidden by guide §3.6). The motto is in the footer.
- **Glassy button:** translucent brand glass (Espresso by day, Sand in the evening, about 80% opaque), a blur behind
  it, a thin light rim and a soft shadow. Where a browser can't blur, it is drawn solid.
- **Corners (every page, D-46):**
  - A round ☰ button top-left and an account button top-right, 44px. They are frosted on marketing pages and plain on
    study screens.
  - ☰ opens a full-height side panel of dark glass that dims the page. The current page is marked with a short line,
    not by color alone.
- **Background:** draped silk drawn in code from brand colors only, plus a tiny SVG grain tinted Espresso by day and
  Ivory in the evening. No stock photos. The home page alone has the approved living-sky exception below.
  The course library (`/courses`) later joined it (D-pending): sky behind the page, solid panels for the cards.
- **Panels:** frosted (Ivory or Walnut, three-quarters opaque, blurred), rounded `--radius-xl`, soft shadow.
- **Readable:** tests compose the darkest Daytime and the lightest Evening point of every background, and require WCAG
  AA for text.
- **No medical clip art** (guide §0, rule 4): no stethoscopes, ECG lines, cartoon nurses, syringes, red crosses or
  hospital blue as decoration.

## Home-page living sky exception (approved Dec 14, 2026)

Christian approved replacing draped silk on the home page only with a realistic sky that follows the visitor's day
([#1545 and Dec 14 update](https://github.com/lilchristxan/Cueory/issues/1545#issuecomment-7705535552)).
The sky's natural colors are an exception for that background alone, including the still CSS gradients.
Shader colors are documented constants; CSS fallback colors use `--sky-*` tokens. Other pages and all UI
surfaces, text, fonts, artwork, buttons and panels retain the existing brand tokens.

The home page's ink follows the sky, including the footer and optional frosted sky widget. Use Evening (light ink)
when the sun is below 4° or storm intensity exceeds 0.6, and Daytime (dark ink) otherwise. The approved 1.2-second
visual transition must not reduce contrast: swap matched text and backplate atomically and cross-fade decorative
artwork only, with no fade under reduced motion. For the home page only, the footer's device choice follows
real time, Light follows real time above 6° and otherwise uses solar noon, and Dark follows real time below −6°
and otherwise uses tonight's sky (sunset + 90 minutes). The selected theme remains the visitor's choice.
Text must meet 4.5:1 over the worst-case sky in every weather and both inks. As the home-only exception to
standard panel opacity, the w16/w19 integration approach uses at least 90% Ivory/Walnut backing for exposed
text and veil surfaces, including the widget and first paint before SkyState. The ordinary 74% Ivory / 78% Walnut
veils give secondary-text bounds of 3.54:1 / 3.43:1; 90% gives 5.30:1 / 5.06:1 (Daytime / Evening).
Cap the home Evening Explore hover/focus glint at 25% peak opacity. Preserve focus and all non-home tokens.
These are analytical integration bounds; verify actual mounted text and interaction states before release.
The sky widget's requested invitation copy is the explicit helper-text exception: “See your live sky”
and “Turn on location”. Location and live weather are default off behind the release gate. The invitation is never
a page-load prompt. See [SKY.md](SKY.md) for the technical contract and release conditions.

## Medication kit artwork exception (D-212)

The realistic drug labels, containers, syringes, tablets, wristbands, clocks and body figure in the medication case
studies use their own `--mk-*` tokens, real-world colours and label-style system fonts, in the same way the Anatomy
Lab keeps conventional anatomical colours. The exception covers that artwork only; see D-212 in
[DECISIONS.md](DECISIONS.md). All surrounding UI stays on the brand tokens.

## Voice: all lowercase (D-47)
Christian's decision (2026-10-31), to match how younger students write.
- **Lowercase:** headlines, taglines, section labels, buttons, navigation and menu items, panels, card titles, footer
  links, browser-tab titles, email and social copy. Examples: "nursing school is hard enough.", "create your free
  account", "support cueory".
- **Normal capitals stay** where accuracy and trust matter more than style:
  - all nursing content: lessons, cards, questions and rationales (ABG, COPD, IV, mmHg and Na+ stay exact);
  - acronyms and proper nouns anywhere (NCLEX, Open RN, YouTube, Ko-fi, Google);
  - legal body text: privacy, terms and disclaimer (their headings can be lowercase);
  - error messages and form instructions that must be read carefully.
- No description that only restates its label (Christian, 2026-11-02).
- **How:** write the copy in lowercase in the source. Never use CSS `text-transform`, which would change acronyms and
  names too. Screen-reader labels stay natural; lowercase reads the same aloud.

## Writing on study screens (Christian, 2026-11-29; learning pages use sentence case, Christian, 2026-12-01)
The all-lowercase voice (D-47) does not apply on study screens or any learning page. Learning pages use proper grammar and punctuation: sentence case for headings, labels, buttons, chips, captions and feedback, and Title Case for course, module and lesson names ("Nursing Math", "Math Refresh"). Units keep their own case (mg, mcg, mL, kg). The building notice above every page is sentence case too ("We're still building. Please support our development. More coming soon!").
- **Plain and professional:** proper grammar and punctuation, in simple, human words.
- **Labels and buttons:** a capital first letter and no period ("Units", "Start", "Study loop"). The same goes for
  headings, list items and accessible names (aria-labels).
- **Full sentences:** a capital first letter and a period.
- **Still lowercase:** marketing pages (home, support, legal, 404) and the "cueory" logo keep the D-47 voice.
- **Sub-topic numbers:** numbering like 1.1, 1.2 shows as bullet points. The order stays in the data; only the visible
  label changes.
- **Cut what explains the obvious:** no sentence that restates a label, a button or what the screen already shows.
- **Icons over text buttons** where the meaning is clear (start, continue, back, expand). Every icon button keeps an
  accessible name.
- **Interface wording only.** Lesson, clinical and unit titles stay exactly as the content has them.

## Accessibility notes (engineering)
- **Low-contrast colors:** Mocha (daytime, 4.28:1 on Ivory) and Bronze (evening) are too low-contrast for small text.
  Use them only for fills, borders and highlights. `tests/unit/tokens.test.ts` enforces text contrast for both
  palettes.
- **Right and wrong answers** (Task 4) use words and icons. The brand has no red or green, and color is never the only
  signal.
- **Motion:** hover scale 1.015–1.04 over 160–240 ms; transitions of 180–280 ms, easing out (guide §7.3). Reduced
  motion removes everything nonessential.
- **Light / Dark / Follow device:** a switch in every page footer. Follow device is the default; a Light or Dark pick
  overrides the device and is remembered in the browser. Colors change; layout never does.

## piccline's page sky, 27 Nov 2026

Christian sent a picture of a soft sky and asked for its palette as the background of piccline's game page. These colors
are for that page only (`/play/piccline`, and `/play/word-path`, the same game): never on other pages, never for text.
Evening is the same sky at dusk. Text that sits straight on the sky is the main ink (Espresso in Daytime, Ivory in
Evening), which measures at least 4.5:1 on every color below; the teal cue line is ink on this page for that reason.

| Role | Daytime HEX | Evening HEX |
| --- | --- | --- |
| Sky blue | `#9FC3DF` | `#2F4F6B` |
| Mist | `#CFE0EC` | `#263A4C` |
| Cream | `#FDF3D6` | `#2E2F33` |
| Sun | `#FBE6A8` | `#5A4D2E` |
| Blush | `#F8D9C2` | `#4A3028` |
| Peach | `#F5B98F` | `#6B4638` |

## wordpill (formerly vialo), 26 Nov 2026

Christian renamed vialo to wordpill and approved its artwork: wordmark B (a horizontal capsule, "word" in white on game green, "pill" in bold oxblood on ivory), icon L1 (the capsule shortened to "w | p" on an ivory tile) and, in Evening, the same art with a thin ivory rim (E1). The letters are outlines taken from Liberation Serif (SIL OFL), drawn by `scripts/generate-wordpill-art.py` into `public/design/games-v2/assets/`.
