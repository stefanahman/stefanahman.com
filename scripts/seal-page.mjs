// Turns one self-contained HTML file into an unlisted, encrypted page:
//   node scripts/seal-page.mjs page.html [link]
// Writes public/l/<id>/ and prints the link. This repo is public, so only the
// ciphertext is stored here. The key exists only in the link, after the #,
// which browsers do not send to the server. Lose the link and the page is gone.
// Pass an existing link to replace that page's content and keep the link working.
// To take a page down, delete its folder.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, webcrypto } from 'node:crypto';

const html = await readFile(process.argv[2]);
const link = process.argv[3]?.match(/\/l\/([\w-]{12})\/#([\w-]{22})$/);
if (process.argv[3] && !link) throw new Error('That is not a complete /l/ link');
const id = link ? link[1] : randomBytes(9).toString('base64url');
const key = link ? Buffer.from(link[2], 'base64url') : randomBytes(16);
const iv = randomBytes(12);
const k = await webcrypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
const sealed = Buffer.from(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, html));

// ?v= changes with every seal, so a cached copy of an older version is never used.
const shell = `<!DOCTYPE html>
<html lang="sv"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>Öppnar</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:18px/1.5 system-ui,sans-serif;background:#222;color:#fff;text-align:center;padding:24px;box-sizing:border-box}</style>
</head><body><p id="m">Öppnar...</p><noscript>Slå på JavaScript för att öppna sidan.</noscript>
<script type="module">
try {
  const raw = Uint8Array.from(atob(location.hash.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const res = await fetch('page.bin?v=${iv.toString('hex')}');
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
console.log(`https://stefanahman.com/l/${id}/#${key.toString('base64url')}`);
