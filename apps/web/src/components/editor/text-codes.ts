// CardConjurer creator/index.html, Text Code / Mana Symbol Code Reference.
// Use real values in parameterized codes so each button copies a working example.
type Section = { title: string; rows: [string, string][] };
export const sections: Section[] = [
  { title: 'Text', rows: [
    ['{nbsp}', 'Keep a word and a symbol together with a nonbreaking space, as in Pay{nbsp}{2}.'],
    ['{lns}', 'Start a new line without extra paragraph spacing.'],
    ['~', 'Use this face’s name up to the first comma.'],
    ['{cardname}', 'Use the full card title from the frame.'],
    ['{-}', 'Insert an em dash (—).'],
    ['{i} {/i}', 'Start and end italics.'],
    ['{bold} {/bold}', 'Start and end bold text.'],
    ['{bullet}', 'Insert a bullet (•).'],
    ['{indent} {/indent}', 'Indent wrapped lines to the current position, then reset the indent.'],
    ['{divider}', 'Start a new line with a dividing bar.'],
    ['{flavor}', 'Add a bar and switch to italic flavor text. The Flavor field does this for you.'],
    ['{oldflavor}', 'Add space and italics without a dividing bar.'],
    ['{roll1–9}', 'Bold a dice roll range. Repeated roll rows get alternating shading.'],
    ['{ruby:森:もり}', 'Place an annotation above the base text, as in furigana or pinyin. Adjust font size manually.'],
  ] },
  { title: 'Symbols', rows: [
    ['{w} {u} {b} {r} {g}', 'White, blue, black, red and green mana. Hybrid and Phyrexian combinations use these five colors.'],
    ['{0} {1} {2} {20}', 'Generic mana. Use any integer from 0 to 20.'],
    ['{x} {y} {z}', 'Variable mana costs.'],
    ['{c} {s} {e}', 'Colorless mana, snow mana and energy.'],
    ['{wu} {wb} {ub} {2w} {2u}', 'Hybrid mana. Combine two colors or a 2 and a color. Slashes also work, as in {W/U}.'],
    ['{pw} {pu} {pb} {pr} {pg}', 'Phyrexian mana.'],
    ['{wup} {wbp} {ubp}', 'Hybrid Phyrexian mana. Add p after the color pair.'],
    ['{t} {untap}', 'Tap and untap.'],
    ['{oldtap} {originaltap}', 'Older tap symbols.'],
    ['{+1} {+0} {-2}', 'Loyalty icons. Use a signed number from −12 to +9.'],
    ['{planeswalker}', 'Planeswalker symbol.'],
    ['{chaos}', 'Planechase chaos symbol.'],
    ['{p}', 'Bloomburrow pawprint.'],
  ] },
  { title: 'Layout', rows: [
    ['{left} {center} {right}', 'Align text to the left, center or right.'],
    ['{justify-left} {justify-center} {justify-right}', 'Set justification to the left, center or right.'],
    ['{permashift12,6}', 'Move the text 12 pixels right and 6 down. Use negative values for left or up. Best for large shifts.'],
    ['{up6} {down6}', 'Move up or down by the given number of pixels.'],
    ['{left6} {right6}', 'Move left or right by the given number of pixels.'],
  ] },
  { title: 'Style', rows: [
    ['{fontsize9pt}', 'Set an absolute font size in points.'],
    ['{fontsize-12} {fontsize6}', 'Shrink by 12 pixels or grow by 6 pixels.'],
    ['{kerning2}', 'Change the spacing between letters.'],
    ['{fontcolor#00FF00}', 'Set the text color. All color codes accept a name like green, a hex value or rgb(0,255,0).'],
    ['{shadow3} {shadow0}', 'Set the shadow distance. Zero removes the shadow.'],
    ['{shadowcolorblack}', 'Set the shadow color.'],
    ['{outline2} {outline0}', 'Set the outline width. Zero removes the outline.'],
    ['{outlinecolorblue}', 'Set the outline color.'],
  ] },
];

const descriptions = new Map<string, string>();
for (const { rows } of sections) {
  for (const [examples, description] of rows) {
    for (const code of examples.split(' ')) {
      if (code.startsWith('{')) descriptions.set(code, description.split('. ')[0]);
    }
  }
}

const colors = { w: 'White', u: 'Blue', b: 'Black', r: 'Red', g: 'Green' };
for (const [letter, name] of Object.entries(colors)) {
  descriptions.set('{' + letter + '}', name + ' mana');
  descriptions.set('{2' + letter + '}', name + ' hybrid mana');
  descriptions.set('{p' + letter + '}', name + ' Phyrexian mana');
}
for (const pair of ['wu', 'ub', 'br', 'rg', 'gw', 'wb', 'ur', 'bg', 'rw', 'gu']) {
  descriptions.set('{' + pair + '}', 'Hybrid mana');
  descriptions.set('{' + pair + 'p}', 'Hybrid Phyrexian mana');
}
for (let n = 0; n <= 20; n++) descriptions.set('{' + n + '}', 'Generic mana');
for (let n = -12; n <= 9; n++) descriptions.set('{' + (n < 0 ? n : '+' + n) + '}', 'Loyalty cost');
for (const [code, label] of Object.entries({
  nbsp: 'Nonbreaking space', lns: 'Line break', i: 'Start italics', '/i': 'End italics',
  bold: 'Start bold', '/bold': 'End bold', t: 'Tap', untap: 'Untap', c: 'Colorless mana', s: 'Snow mana', e: 'Energy',
})) descriptions.set('{' + code + '}', label);

export function completions(prefix: string) {
  const query = prefix.toLowerCase().replace(/^([wubrg2])\//, '$1');
  return [...descriptions].filter(([code]) => code.startsWith('{' + query))
    .sort(([a], [b]) => Number(b === '{' + query + '}') - Number(a === '{' + query + '}'));
}
