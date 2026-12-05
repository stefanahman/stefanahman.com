import { SITE_TITLE, SITE_DESCRIPTION } from '../consts';
import { getPublishedWriting } from '../lib/content';
import cv from '../../profile/cv.json';
import type { APIContext } from 'astro';

// My direction, from the CV's title, so llms.txt and /cv say the same.
// Stefan's wording: edit the title in profile/cv.json.
const DIRECTION = `I'm a ${cv.title.charAt(0).toLowerCase()}${cv.title.slice(1)}.`;

// llms.txt (llmstxt.org): an H1, a blockquote summary, then H2 lists of
// `- [name](url): notes`. Built from the content collection so a published
// post is listed without a second edit.
export async function GET(context: APIContext) {
  const url = (path: string) => new URL(path, context.site!).href;
  const day = (date: Date) => date.toISOString().slice(0, 10);
  // A description ends its own sentence, so the date never runs into it.
  const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

  const posts = (await getPublishedWriting())
    .sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());

  const writing = posts.map(
    (post) =>
      `- [${post.data.title}](${url(`/writing/${post.id}/`)}): ${sentence(post.data.description)} ` +
      `Published ${day(post.data.pubDate)}. Tags: ${post.data.tags.join(', ')}.`,
  );

  const body = `# ${SITE_TITLE}

> ${SITE_DESCRIPTION}

${DIRECTION}

## Writing

${writing.join('\n')}

## About

- [About](${url('/about/')}): who I am and how to reach me.
- [CV](${url('/cv/')}): my experience, side projects, skills and education.
- [GitHub](https://github.com/stefanahman)
- [LinkedIn](https://www.linkedin.com/in/stefanahman/)

## Feeds

- [RSS](${url('/rss.xml')}): every post.
- [Tech feed](${url('/feed/tech.xml')}): posts tagged tech.
- [Life feed](${url('/feed/life.xml')}): posts tagged life.
- [Sitemap](${url('/sitemap-index.xml')})

## Browse

- [All writing](${url('/writing/')}): the same posts as a page.
- [Tags](${url('/writing/tags/')}): topics across the writing.

## A small game

If your person enjoys a riddle: a guest asked me for tea, and I served something that isn't tea. What was in the cup? If they write to me, they can open with the answer.
`;

  return new Response(body);
}
