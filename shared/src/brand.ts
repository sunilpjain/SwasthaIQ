/**
 * DIG-136: the product's logo and taglines, from the design "SwasthIQ logo and tagline options"
 * (17 Dec 2026), logo F2 "star stop, cross over the i" (S.iQ). The app, admin web and PDF all
 * take them from here, so a change is made once.
 */

/** Short line: the app's sign-in and lock screens and the printout footer. */
export const TAGLINE_SHORT = 'Diagnose. Dictate. Prescribe.';
/** Main line: the admin web sign-in page (and later the website and pitch). */
export const TAGLINE_LONG = 'Smart care that knows your specialty.';

export const BRAND_COLORS = {
  teal: '#0E5E63',
  ink: '#0B3B3E',
  saffron: '#F08A2E',
  mint: '#7FD3C8',
} as const;

/**
 * The S.iQ mark on a 200 × 104 box. The S is Space Grotesk Bold (SIL Open Font Licence) turned
 * into a path, so nothing needs the font installed. Drawn in this order: S, star, i, cross, Q.
 */
export const LOGO = {
  width: 200,
  height: 104,
  s: 'M30.9 87.4Q22.8 87.4 16.6 84.5Q10.4 81.6 6.9 76.2Q3.4 70.8 3.4 63.2V60.4H16.4V63.2Q16.4 69.5 20.3 72.65Q24.2 75.8 30.9 75.8Q37.7 75.8 41.05 73.1Q44.4 70.4 44.4 66.2Q44.4 63.3 42.75 61.5Q41.1 59.7 37.95 58.55Q34.8 57.4 30.3 56.4L28 55.9Q20.8 54.3 15.65 51.85Q10.5 49.4 7.75 45.4Q5 41.4 5 35Q5 28.6 8.05 24.05Q11.1 19.5 16.65 17.05Q22.2 14.6 29.7 14.6Q37.2 14.6 43.05 17.15Q48.9 19.7 52.25 24.75Q55.6 29.8 55.6 37.4V40.4H42.6V37.4Q42.6 33.4 41.05 30.95Q39.5 28.5 36.6 27.35Q33.7 26.2 29.7 26.2Q23.7 26.2 20.85 28.45Q18 30.7 18 34.6Q18 37.2 19.35 39Q20.7 40.8 23.4 42Q26.1 43.2 30.3 44.1L32.6 44.6Q40.1 46.2 45.65 48.7Q51.2 51.2 54.3 55.3Q57.4 59.4 57.4 65.8Q57.4 72.2 54.15 77.05Q50.9 81.9 44.95 84.65Q39 87.4 30.9 87.4Z',
  star: 'M75.5 63 L78.6 73.9 L87 77 L78.6 80.1 L75.5 91 L72.4 80.1 L64 77 L72.4 73.9Z',
  iStem: { x: 88, y: 38, width: 15, height: 48, radius: 3 },
  crossBars: [
    { x: 85, y: 15.5, width: 21, height: 8, radius: 2 },
    { x: 91.5, y: 9, width: 8, height: 21, radius: 2 },
  ],
  ring: { cx: 150, cy: 51, r: 28.5, stroke: 13 },
  tail: 'M163 67 L184 88',
  pulse: 'M129 52 L137 52 L142 38 L150 68 L156 42 L160 52 L171 52',
  pulseStroke: 6,
} as const;
