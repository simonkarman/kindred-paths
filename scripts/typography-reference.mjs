// Dark pixels measured on original V1 Chromium PNGs at collection commit 7c4c314.
// These references stay fixed when the general image baselines are regenerated.
// Whole-card pixelmatch excludes antialiased edges and can miss thinner letterforms.
// Golden Eight covers italic reminder text. The other three include regular rules,
// mana, legends and creature types. Each sample has a light, unobstructed background.
const reference = {
  tctd1a5c: [20187, 16311, 93972],
  '7u5oov2l': [21232, 27701, 50910],
  '8a8vucpt': [24267, 25759, 97747],
  ekjxhpno: [28900, 25314, 22804],
};
const regions = [
  ['title', 175, 160, 1190, 281],
  ['type', 175, 1610, 1400, 1710],
  ['rules', 176, 1780, 1820, 2440],
];

export function checkTypography(cid, { width, height, data }) {
  if (!Object.hasOwn(reference, cid)) return [];
  if (width !== 2010 || height !== 2814) return ['expected a full-size V1 card'];
  const issues = [];
  for (const [index, [name, left, top, right, bottom]] of regions.entries()) {
    let count = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        if (data[i] + 2 * data[i + 1] + data[i + 2] < 4 * 100) count += 1;
      }
    }
    const expected = reference[cid][index];
    // Allow small platform differences. The old Node renderer was 5–16% lighter.
    if (Math.abs(count / expected - 1) > 0.02) {
      issues.push(`${name} has ${count} dark pixels, expected ${expected} ±2% from V1`);
    }
  }
  return issues;
}
