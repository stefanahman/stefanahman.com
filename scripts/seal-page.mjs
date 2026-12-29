// Turns one self-contained HTML file into an unlisted, encrypted page:
//   node scripts/seal-page.mjs page.html [link] [preview.jpg]
// Writes public/l/<id>/ and prints the link. This repo is public, so only the
// ciphertext is stored here. The key exists only in the link, after the #,
// which browsers do not send to the server. Lose the link and the page is gone.
// Pass an existing link to replace that page's content and keep the link working.
// The preview (1200x630) is what chat apps show for the link. It is public and
// readable without the key, so keep names and other private details out of it.
// To take a page down, delete its folder.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, webcrypto } from 'node:crypto';

const html = await readFile(process.argv[2]);
const link = process.argv[3]?.match(/\/l\/([\w-]{12})\/#([\w-]{22})$/);
if (process.argv[3] && !link) throw new Error('That is not a complete /l/ link');
const id = link ? link[1] : randomBytes(9).toString('base64url');
const key = link ? Buffer.from(link[2], 'base64url') : randomBytes(16);
const iv = randomBytes(12);
const k = await webcrypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
const preview = process.argv[4];
const version = iv.toString('hex');
const sealed = Buffer.from(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, html));

const base = `https://stefanahman.com/l/${id}`;
const previewTags = preview
  ? `
<meta property="og:type" content="website">
<meta property="og:url" content="${base}/">
<meta property="og:title" content="En present">
<meta property="og:description" content="Tryck för att öppna den.">
<meta property="og:image" content="${base}/preview.jpg?v=${version}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`
  : '';

// ?v= changes with every seal, so a cached copy of an older version is never used.
const shell = `<!DOCTYPE html>
<html lang="sv"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>${preview ? 'En present' : 'Öppnar'}</title>${previewTags}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:18px/1.5 system-ui,sans-serif;background:#222;color:#fff;text-align:center;padding:24px;box-sizing:border-box}</style>
</head><body><p id="m">Öppnar...</p><noscript>Slå på JavaScript för att öppna sidan.</noscript>
<script type="module">
try {
  const raw = Uint8Array.from(atob(location.hash.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const res = await fetch('page.bin?v=${version}');
  if (!res.ok) throw new Error(res.status);
  const buf = await res.arrayBuffer();
  const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
  const html = new TextDecoder().decode(out);
  document.open(); document.write(html); document.close();
} catch {
  document.getElementById('m').textContent = 'Det gick inte att öppna sidan. Skanna QR-koden igen.';
}
</script></body></html>
`;
const dir = `public/l/${id}`;
await mkdir(dir, { recursive: true });
await writeFile(`${dir}/index.html`, shell);
await writeFile(`${dir}/page.bin`, Buffer.concat([iv, sealed]));
if (preview) await copyFile(preview, `${dir}/preview.jpg`);
console.log(`${base}/#${key.toString('base64url')}`);
