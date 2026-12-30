// The wall copy: the small JPG of a photograph that hangs in the gallery, made
// from the original Stefan exports. The original stays outside the repository
// and is what the print lab gets.
//
//   pnpm wall-copy <original> <exhibition>/<name> [--replace]
//
// Writes src/content/gallery/<exhibition>/<name>.jpg: turned upright, cropped
// around the middle to the nearest frame, 1200 px on the long side, in sRGB,
// and without the camera's data, which can hold where the photo was taken.
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const GALLERY = resolve(dirname(fileURLToPath(import.meta.url)), '../src/content/gallery');
const USAGE = 'Usage: pnpm wall-copy <original> <exhibition>/<name> [--replace]';

/** The long side of Lightroom's small export, which is never an original. */
const SMALL_EXPORT = 2048;
/** The shapes there are frames for: SHAPES in src/lib/gallery.ts. */
export const SHAPES = [
  { name: '3:2', width: 1200, height: 800 },
  { name: 'square', width: 1200, height: 1200 },
  { name: '4:5', width: 960, height: 1200 },
];

/** How much of the photograph a crop to the shape cuts away, from 0 to 1. */
function cutBy(shape, ratio) {
  const target = shape.width / shape.height;
  return 1 - Math.min(ratio / target, target / ratio);
}

/** The wall copy of an original, and what was done to it. */
export async function wallCopy(original) {
  const unreadable = (error) => {
    throw new Error(`Cannot read ${original} as a whole photograph (${error.message}). Fetch it again, or export it from Lightroom as JPG.`);
  };
  // Reads every pixel: making the copy alone skips what the crop cuts, and
  // would not notice an original whose end is missing.
  await sharp(original).stats().catch(unreadable);
  const image = sharp(original);
  const { autoOrient: size } = await image.metadata();
  const ratio = size.width / size.height;
  const shape = SHAPES.reduce((best, next) => (cutBy(next, ratio) < cutBy(best, ratio) ? next : best));
  if (Math.max(size.width, size.height) <= SMALL_EXPORT || size.width < shape.width || size.height < shape.height) {
    throw new Error(
      `${original} is ${size.width}x${size.height} px, too small to be an original. ` +
        'Export it again from Lightroom in full size ("Largest Available Dimensions" on the phone).',
    );
  }
  // sharp converts to sRGB and leaves all metadata out unless told otherwise.
  const jpg = await image
    .autoOrient()
    .resize(shape.width, shape.height, { fit: 'cover' })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  const side = ratio > shape.width / shape.height ? 'width' : 'height';
  return { jpg, size, shape, cut: cutBy(shape, ratio), side };
}

/** Where the wall copy goes, once the original and the name are fit for it. */
export async function placeFor(original, name, { replace = false, gallery = GALLERY } = {}) {
  if (!existsSync(original)) throw new Error(`There is no file ${original}`);
  for (let folder = dirname(await realpath(original)); folder !== dirname(folder); folder = dirname(folder)) {
    if (existsSync(join(folder, '.git'))) {
      throw new Error(`${original} is inside the repository ${folder}, where it could be committed. Move the original out first.`);
    }
  }
  const [, exhibition, photo] = /^([a-z0-9-]+)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(name) ?? [];
  if (!photo) {
    throw new Error(`"${name}" is not <exhibition>/<name> in small letters a-z, digits and hyphens, as winter-2027/the-fence`);
  }
  if (!existsSync(join(gallery, `${exhibition}.yaml`))) {
    throw new Error(`There is no exhibition ${exhibition}: src/content/gallery/${exhibition}.yaml is missing`);
  }
  const place = join(gallery, `${name}.jpg`);
  if (existsSync(place)) {
    if (replace) return place;
    throw new Error(`${name}.jpg is already there. --replace gives the same photograph a new copy; another photograph needs another name.`);
  }
  // The address is /gallery/<name>/, without the exhibition, for a photograph (its .md) and a series alike.
  const series = new RegExp(`series:\\s*["']?${photo}["']?\\s*(?:[,}#]|$)`, 'm');
  for (const file of await readdir(gallery, { recursive: true })) {
    const taken = file.endsWith('.yaml')
      ? series.test(await readFile(join(gallery, file), 'utf8'))
      : [`${photo}.jpg`, `${photo}.md`].includes(basename(file)) && join(gallery, file) !== join(gallery, `${name}.md`);
    if (taken) {
      throw new Error(`The address /gallery/${photo}/ is taken by src/content/gallery/${file}. Give this photograph another name.`);
    }
  }
  return place;
}

/** Makes the wall copy of an original and writes it where it hangs. */
export async function hang(original, name, options) {
  const place = await placeFor(original, name, options);
  const copy = await wallCopy(original);
  await mkdir(dirname(place), { recursive: true });
  await writeFile(place, copy.jpg);
  return { place, ...copy };
}

async function main(args) {
  const replace = args.includes('--replace');
  const [original, name, ...rest] = args.filter((arg) => arg !== '--replace');
  if (!original || !name || rest.length || original.startsWith('-')) throw new Error(USAGE);

  // pnpm runs this in the repository's root, and says in INIT_CWD where it was called.
  const { place, jpg, size, shape, cut, side } = await hang(resolve(process.env.INIT_CWD ?? '', original), name, { replace });
  console.log(`${relative(process.cwd(), place)}: ${shape.width}x${shape.height} px, ${Math.round(jpg.length / 1000)} kB`);
  console.log(`Original: ${size.width}x${size.height} px`);
  console.log(
    cut < 0.005
      ? `Shape: ${shape.name}, nothing cut`
      : `Shape: ${shape.name}, which cuts ${Math.round(cut * 100)}% of the ${side}, half at each end. Look at the copy before it hangs.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
