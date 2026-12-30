import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const writing = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/writing' }),
  schema: z.object({
    title: z.string(),
    description: z.string().min(10, 'description must be at least 10 characters'),
    pubDate: z.date(),
    updatedDate: z.date().optional(),
    draft: z.boolean().default(false),
    tags: z.array(z.string()).default([]),
    image: z.string().optional(),
    related: z.array(z.string()).optional(),
  }),
});

// The gallery: one file per exhibition with what hangs where, and one file per
// photograph with its picture beside it. The text of a photograph is its story.
const printSize = z.string().regex(/^\d+x\d+$/, 'size in cm, like 30x40');

const exhibitions = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/gallery' }),
  schema: z.object({
    title: z.string(),
    dates: z.string(),
    // The introduction at the entrance, one text for each paragraph.
    words: z.array(z.string()).min(1),
    note: z.string().optional(),
    prices: z.record(printSize, z.number().int().positive()),
    wall: z.array(
      z.union([
        z.string(),
        z.object({
          series: z.string(),
          title: z.string(),
          year: z.number(),
          words: z.array(z.string()).min(1),
          photos: z.array(z.string()).length(4, 'a series hangs as four frames'),
        }),
      ]),
    ),
  }),
});

const photos = defineCollection({
  loader: glob({ pattern: '*/*.md', base: './src/content/gallery' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      year: z.number(),
      image: image(),
      alt: z.string(),
      // The Stripe payment link for this photograph in each size.
      links: z.record(printSize, z.url().startsWith('https://buy.stripe.com/')),
    }),
});

// What the shop has to say: the terms and the privacy policy, in Swedish.
const shop = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/shop' }),
  schema: z.object({ title: z.string(), description: z.string() }),
});

export const collections = { writing, exhibitions, photos, shop };
