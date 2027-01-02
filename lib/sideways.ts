// Is this sheet of paper lying on its side? (P-053) Arithmetic only, no AI.
// A filled sheet has many long thin lines one under the other and few columns. When the long lines run top to bottom, it is on its side.
// Tried on 55 real photos: the 4 sheets on their side were found, one of them taken with a responsable's own phone, and no other photo was touched.
// No automatic cutting around the sheet: tried, it lost the first rows of a real one.
export const LOOK = 1000; // longest side of the small copy to give here
export function isSideways(rgba: Uint8ClampedArray | Uint8Array, W: number, H: number): boolean {
  const S = 4, RUN = 40, g = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) g[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  // part of a thin line: darker than light paper on both sides of it
  const thin = (i: number, d: number) => { const a = g[i - d * S], b = g[i + d * S], m = a < b ? a : b; return m > 105 && m - g[i] > 7; };
  let across = 0, down = 0; // points that belong to a straight line at least 40 long
  for (let y = S + 1; y < H - S; y++) for (let x = 0, n = 0, i = y * W; x < W; x++, i++) { n = thin(i, W) || thin(i - W, W) ? n + 1 : 0; if (n >= RUN) across++; }
  for (let x = S + 1; x < W - S; x++) for (let y = 0, n = 0, i = x; y < H; y++, i += W) { n = thin(i, 1) || thin(i - 1, 1) ? n + 1 : 0; if (n >= RUN) down++; }
  return down > 4000 && across / down < 0.2;
}
