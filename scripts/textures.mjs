// Writes public/textures/textures.json from the image files in public/textures/.
// Name each photo after its slot: grass.jpg, asphalt.jpg, concrete.jpg, brick.jpg, siding.jpg, shingles.jpg, wood.jpg,
// stucco.jpg, slate.jpg
// (png and webp work too). An optional normal map is <slot>_normal.<ext>. Sizes already in textures.json are kept.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'textures');
const SLOTS = ['grass', 'asphalt', 'concrete', 'brick', 'siding', 'shingles', 'wood', 'stucco', 'slate'];
const old = existsSync(join(dir, 'textures.json')) ? JSON.parse(readFileSync(join(dir, 'textures.json'), 'utf8')) : {};
const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
const out = {};
for (const s of SLOTS) {
  const file = files.find((f) => f.toLowerCase().replace(/\.[^.]+$/, '') === s);
  if (!file) continue;
  const normal = files.find((f) => f.toLowerCase().replace(/\.[^.]+$/, '') === s + '_normal');
  // metres per copy and the mean (linear) colour, which the building shader tints from, are kept
  out[s] = { file, ...(old[s]?.metres ? { metres: old[s].metres } : {}), ...(normal ? { normal } : {}), ...(old[s]?.mean && old[s].file === file ? { mean: old[s].mean } : {}) };
}
writeFileSync(join(dir, 'textures.json'), JSON.stringify(out, null, 2) + '\n');
const used = Object.keys(out);
console.log(used.length ? `textures.json: ${used.join(', ')}` : 'textures.json: no photo textures found, the game uses its drawn ones');
const stray = files.filter((f) => !Object.values(out).some((e) => e.file === f || e.normal === f));
if (stray.length) console.log('not used (name them after a slot):', stray.join(', '));
