import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillOffline } from './cv-offline.mjs';

const PAGE = [
  '<link rel="stylesheet" href="/_astro/cv.css">',
  '<ul class="cv-contact"><template data-private="contact" data-astro-cid-x></template><li>linkedin</li></ul>',
  '<template data-private="availability"></template>',
  '<section class="cv-section" data-offline="projects"><h2>Side projects</h2><ul class="cv-entries"><li>owl</li></ul></section>',
  '<script type="module">track()</script><script defer src="https://umami.example/u"></script>',
].join('');
const PARTS = { contact: '<li>private email</li>\n', availability: '<p>Available soon.</p>', projects: '<p>More on GitHub.</p>' };

test('the private parts fill their slots, and the side projects list is replaced', () => {
  const out = fillOffline(PAGE, PARTS, { '/_astro/cv.css': 'body{}' });
  assert.match(out, /<ul class="cv-contact"><li>private email<\/li><li>linkedin<\/li><\/ul>/);
  assert.match(out, /<p>Available soon\.<\/p>/);
  assert.match(out, /<h2>Side projects<\/h2><p>More on GitHub\.<\/p><\/section>/);
  assert.doesNotMatch(out, /owl/);
});

test('the offline file is self-contained and reports to no one', () => {
  const out = fillOffline(PAGE, PARTS, { '/_astro/cv.css': 'body{}' });
  assert.match(out, /<style>body\{\}<\/style>/);
  assert.doesNotMatch(out, /<link|<script/);
});

test('a missing part, a TODO or a missing stylesheet stops the build', () => {
  const styles = { '/_astro/cv.css': 'body{}' };
  const { contact, ...withoutContact } = PARTS;
  assert.throws(() => fillOffline(PAGE, withoutContact, styles), /no private part for "contact"/);
  assert.throws(() => fillOffline(PAGE, { ...PARTS, availability: '<p>TODO</p>' }, styles), /still says TODO/);
  assert.throws(() => fillOffline(PAGE, PARTS, {}), /no stylesheet/);
});
