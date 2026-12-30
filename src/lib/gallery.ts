import { getCollection, getEntry, type CollectionEntry } from 'astro:content';

/** The exhibition on now: the name of a file in src/content/gallery. */
const ON_NOW = 'winter-2027';

export const GALLERY = '/gallery/';

/** The pages of the shop, each a text in src/content/shop with an address under /gallery/. */
export const SHOP_TEXTS = ['terms', 'privacy'] as const;

/** How many words fit on the wall of an introduction, on the smallest phones too. */
const MOST_WORDS = { exhibition: 100, series: 80 };

export interface Print {
  size: string;
  price: number;
  link: string;
}
export type Photo = CollectionEntry<'photos'>['data'] & {
  id: string;
  /** Smallest first. */
  prints: Print[];
  entry: CollectionEntry<'photos'>;
  shape: Shape;
  series?: Series;
};
export interface Series {
  id: string;
  title: string;
  year: number;
  words: string[];
  photos: Photo[];
}
export interface Exhibition {
  title: string;
  dates: string;
  /** The introduction at the entrance, one text for each paragraph. */
  words: string[];
  note?: string;
  /** Left to right: a photograph, or a series of four. */
  wall: (Photo | Series)[];
  /** Every photograph, in the order you meet them. */
  photos: Photo[];
  series: Series[];
}

export const isSeries = (piece: Photo | Series): piece is Series => 'photos' in piece;

/**
 * The frames are rendered pictures, one for each shape: 3:2, 4:5 and square.
 * w and h are the photograph's size on the wall in metres. The rest scales the
 * frame, by where it hangs: [wide window, narrow window].
 */
export const SHAPES = {
  '15': { ratio: 3 / 2, w: 1.83, h: 1.22, wall: [1, 0.6] },
  '10': { ratio: 1, w: 1.4, h: 1.4, wall: [1, 0.7] },
  '08': { ratio: 4 / 5, w: 1.22, h: 1.525, wall: [1, 0.76] },
} as const;
export type Shape = keyof typeof SHAPES;

function shapeOf(id: string, { width, height }: { width: number; height: number }): Shape {
  const ratio = width / height;
  const shape = (Object.keys(SHAPES) as Shape[]).find((s) => Math.abs(ratio / SHAPES[s].ratio - 1) < 0.02);
  if (!shape) {
    throw new Error(`Gallery: ${id} is ${width}x${height}. There are frames for 3:2, 4:5 and square.`);
  }
  return shape;
}

export async function getExhibition(): Promise<Exhibition> {
  const exhibition = await getEntry('exhibitions', ON_NOW);
  if (!exhibition) throw new Error(`Gallery: there is no src/content/gallery/${ON_NOW}.yaml`);
  const entries = await getCollection('photos', ({ id }) => id.startsWith(`${ON_NOW}/`));

  const prices = Object.entries(exhibition.data.prices).sort(([, a], [, b]) => a - b);
  const printsOf = (id: string, { data }: CollectionEntry<'photos'>): Print[] =>
    prices.map(([size, price]) => {
      const link = data.links[size];
      if (!link) throw new Error(`Gallery: ${id}.md has no payment link for ${size}`);
      return { size, price, link };
    });

  const photo = (id: string, series?: Series): Photo => {
    const entry = entries.find((e) => e.id === `${ON_NOW}/${id}`);
    if (!entry) throw new Error(`Gallery: ${ON_NOW}.yaml hangs "${id}", and there is no ${ON_NOW}/${id}.md`);
    return { ...entry.data, id, entry, series, shape: shapeOf(id, entry.data.image), prints: printsOf(id, entry) };
  };

  const wall = exhibition.data.wall.map((piece) => {
    if (typeof piece === 'string') return photo(piece);
    const series: Series = { id: piece.series, title: piece.title, year: piece.year, words: piece.words, photos: [] };
    series.photos = piece.photos.map((id) => photo(id, series));
    return series;
  });
  const photos = wall.flatMap((piece) => (isSeries(piece) ? piece.photos : [piece]));
  const series = wall.filter(isSeries);

  // Each one has its own address under /gallery/, so no two may share a name.
  const ids = [...photos, ...series].map((piece) => piece.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw new Error(`Gallery: "${twice}" hangs twice in ${ON_NOW}.yaml`);
  const taken = SHOP_TEXTS.find((id) => ids.includes(id));
  if (taken) throw new Error(`Gallery: /gallery/${taken}/ is a page of the shop, so nothing on the wall can be called "${taken}"`);

  const { title, dates, words, note } = exhibition.data;
  for (const [i, text] of [{ title, words }, ...series].entries()) {
    const count = text.words.join(' ').split(/\s+/).length;
    const most = i ? MOST_WORDS.series : MOST_WORDS.exhibition;
    if (count > most) throw new Error(`Gallery: the introduction to "${text.title}" is ${count} words long. Its wall has room for ${most}.`);
  }
  return { title, dates, words, note, wall, photos, series };
}

/** 1200 -> "1 200 kr", with spaces that never break the line. */
export const kr = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0')}\u00a0kr`;
/** "30x40" -> "30 × 40 cm" */
export const cm = (size: string) => `${size.replace('x', ' × ')} cm`;
