import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { hang, placeFor, SHAPES, wallCopy } from './wall-copy.mjs';

let folder;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wall-copy-'));
});
after(() => rm(folder, { recursive: true }));

const plain = (width, height, background = '#808080') => sharp({ create: { width, height, channels: 3, background } });
async function original(name, image) {
  const path = join(folder, name);
  await image.toFile(path);
  return path;
}
/** The colour of the pixel at x, y, counted from the top left. */
async function colour(jpg, left, top) {
  return [...(await sharp(jpg).extract({ left, top, width: 1, height: 1 }).raw().toBuffer())];
}
function assertNear(actual, expected, what) {
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) <= 4), `${what}: ${actual}, not ${expected}`);
}

test('each original gets the nearest frame, 1200 px on the long side', async () => {
  // [original] -> [wall copy], share cut away
  const cases = [
    [[6000, 4000], [1200, 800], 0], // a camera, lying
    [[4000, 6000], [960, 1200], 0.17], // a camera, standing
    [[4000, 3000], [1200, 800], 0.11], // a drone or a phone
    [[3000, 3000], [1200, 1200], 0],
    [[4000, 5000], [960, 1200], 0],
  ];
  for (const [[width, height], copy, cut] of cases) {
    const made = await wallCopy(await original('size.jpg', plain(width, height)));
    const meta = await sharp(made.jpg).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', ...copy], `${width}x${height}`);
    assert.equal(Number(made.cut.toFixed(2)), cut, `${width}x${height}`);
  }
});

test('the shapes are those of the frames in gallery.ts', async () => {
  const gallery = await readFile(new URL('../src/lib/gallery.ts', import.meta.url), 'utf8');
  const frames = [...gallery.matchAll(/ratio: (\d+)(?: \/ (\d+))?,/g)].map(([, w, h = 1]) => w / h);
  assert.equal(frames.length, SHAPES.length);
  for (const frame of frames) {
    assert.ok(SHAPES.some(({ width, height }) => Math.abs(width / height / frame - 1) < 0.001), `a shape of ${frame}`);
  }
});

test('the crop keeps the middle', async () => {
  // 4:3 with a red band at the top and a blue one at the bottom, each as wide as what 3:2 cuts there.
  const band = (background) => ({ create: { width: 4000, height: 160, channels: 3, background } });
  const image = plain(4000, 3000).composite([
    { input: band('#ff0000'), top: 0, left: 0 },
    { input: band('#0000ff'), top: 2840, left: 0 },
  ]);
  const { jpg } = await wallCopy(await original('bands.png', image));
  assertNear(await colour(jpg, 600, 2), [128, 128, 128], 'top');
  assertNear(await colour(jpg, 600, 797), [128, 128, 128], 'bottom');
});

test('a photo the camera saved on its side is turned upright', async () => {
  // Stored lying with red to the left; orientation 6 says to turn it a quarter clockwise, which puts red at the top.
  const red = { create: { width: 1000, height: 3200, channels: 3, background: '#ff0000' } };
  const image = plain(4000, 3200).composite([{ input: red, left: 0, top: 0 }]).withMetadata({ orientation: 6 }).jpeg();
  const { jpg, size } = await wallCopy(await original('turned.jpg', image));
  assert.deepEqual([size.width, size.height], [3200, 4000]);
  assertNear(await colour(jpg, 480, 15), [254, 0, 0], 'top');
  assertNear(await colour(jpg, 480, 1185), [128, 128, 128], 'bottom');
});

test('colours from a wider profile keep their look in sRGB', async () => {
  // The same colour, saved with the numbers Display P3 has for it.
  const image = plain(2400, 2400, { r: 200, g: 100, b: 50 }).withIccProfile('p3').png();
  const path = await original('p3.png', image);
  const [red] = await sharp(path, { ignoreIcc: true }).raw().toBuffer();
  assert.ok(red < 195, `the original has other numbers than sRGB: ${red}`);
  const { jpg } = await wallCopy(path);
  assertNear(await colour(jpg, 5, 5), [200, 100, 50], 'colour');
  assert.equal((await sharp(jpg).metadata()).icc, undefined);
});

const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="59,20.0N"/></rdf:RDF></x:xmpmeta>`;

test('nothing the camera wrote is left, the place least of all', async () => {
  const image = plain(3000, 2000).withExif({ IFD0: { Make: 'DJI' }, IFD3: { GPSLatitude: '59/1 20/1 0/1', GPSLatitudeRef: 'N' } }).withXmp(XMP).jpeg();
  const path = await original('gps.jpg', image);
  const before = await sharp(path).metadata();
  assert.ok(before.exif && before.xmp, 'the original has camera data');
  const { exif, xmp } = await sharp((await wallCopy(path)).jpg).metadata();
  assert.deepEqual({ exif, xmp }, { exif: undefined, xmp: undefined });
});

test('a small export, half a file and something else are refused, with what to do', async () => {
  // Lightroom's small export, and one that is long enough but would be enlarged.
  for (const [width, height] of [[2048, 1365], [3000, 700]]) {
    const small = await original('small.jpg', plain(width, height));
    await assert.rejects(wallCopy(small), new RegExp(`${width}x${height} px, too small.*Largest Available Dimensions`, 's'));
  }
  // The second one misses only rows that the crop to 3:2 cuts away.
  for (const [height, left] of [[2000, 0.5], [2250, 0.97]]) {
    const part = await original('part.jpg', plain(3000, height).jpeg());
    await truncate(part, Math.floor((await stat(part)).size * left));
    await assert.rejects(wallCopy(part), /whole photograph.*Fetch it again/s, `${left} of 3000x${height}`);
  }
  const text = join(folder, 'text.jpg');
  await writeFile(text, 'not a photo');
  await assert.rejects(wallCopy(text), /Cannot read/);
});

test('the copy only goes where a photograph can hang', async () => {
  const gallery = join(folder, 'gallery');
  const at = { gallery };
  await mkdir(join(gallery, 'winter-2027'), { recursive: true });
  await writeFile(join(gallery, 'winter-2027.yaml'), 'wall:\n  - series: first-snow\n    title: First snow\n');
  await writeFile(join(gallery, 'spring-2027.yaml'), 'wall:\n  - {series: "the-lake", title: The lake}\n  - series: the-moor # four\n');
  await writeFile(join(gallery, 'winter-2027/the-fence.jpg'), '');
  await writeFile(join(gallery, 'winter-2027/the-tree.md'), '');
  const file = await original('outside.jpg', plain(3000, 2000));

  assert.equal(await placeFor(file, 'winter-2027/the-tree', at), join(gallery, 'winter-2027/the-tree.jpg'));
  assert.equal(await placeFor(file, 'winter-2027/the-fence', { ...at, replace: true }), join(gallery, 'winter-2027/the-fence.jpg'));
  await assert.rejects(placeFor(file, 'winter-2027/the-fence', at), /already there.*--replace/s);
  await assert.rejects(placeFor(file, 'spring-2027/the-fence', { ...at, replace: true }), /taken by .*winter-2027.the-fence\.jpg/);
  await assert.rejects(placeFor(file, 'spring-2027/the-tree', at), /taken by .*winter-2027.the-tree\.md/);
  await assert.rejects(placeFor(file, 'spring-2027/first-snow', at), /taken by .*winter-2027\.yaml/);
  for (const series of ['the-lake', 'the-moor']) {
    await assert.rejects(placeFor(file, `winter-2027/${series}`, at), /taken by .*spring-2027\.yaml/);
  }
  assert.ok(await placeFor(file, 'winter-2027/first', at), 'a name that only starts the same is free');
  await assert.rejects(placeFor(file, 'autumn-2027/the-tree', at), /no exhibition autumn-2027/);
  for (const name of ['the-tree', 'winter-2027/The Tree', 'winter-2027/trädet', '../winter-2027/the-tree', 'winter-2027/-tree']) {
    await assert.rejects(placeFor(file, name, at), /is not <exhibition>\/<name>/, name);
  }
  await assert.rejects(placeFor(join(folder, 'gone.jpg'), 'winter-2027/the-tree', at), /no file/);

  // The first photograph of an exhibition, which has no folder yet.
  const { place } = await hang(file, 'spring-2027/the-hill', at);
  assert.equal((await sharp(place).metadata()).width, 1200);
});

test('an original inside any checkout is refused, a worktree included', async () => {
  const checkout = join(folder, 'checkout');
  await mkdir(join(checkout, 'photos'), { recursive: true });
  await writeFile(join(checkout, '.git'), 'gitdir: elsewhere'); // a file in a worktree, a folder in a clone
  const file = join(checkout, 'photos/original.jpg');
  await writeFile(file, '');
  const link = join(folder, 'link.jpg');
  await symlink(file, link);
  for (const path of [file, link]) {
    await assert.rejects(placeFor(path, 'winter-2027/the-tree', { gallery: join(folder, 'gallery') }), /inside the repository .*checkout/);
  }
});
