// Adds ?v=<content hash> to asset links in the built site, so browsers fetch a file
// again as soon as it changes, even though .htaccess lets them cache it for a long time.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const hash = (...parts) => {
  const h = createHash('sha256');
  for (const part of parts) h.update(part);
  return h.digest('hex').slice(0, 10);
};

async function list(dir, ext) {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter(e => e.isFile() && e.name.endsWith(ext)).map(e => path.join(e.parentPath ?? e.path, e.name)).sort();
}

export async function versionAssets(out) {
  // Scripts import each other, so they share one version.
  const scripts = await list(path.join(out, 'assets/scripts'), '.js');
  const sources = await Promise.all(scripts.map(file => fs.readFile(file, 'utf8')));
  const scriptVersion = hash(...sources);
  await Promise.all(scripts.map((file, i) => fs.writeFile(file,
    sources[i].replace(/(\bfrom\s*['"]\.{1,2}\/[^'"?]+\.js)(['"])/g, `$1?v=${scriptVersion}$2`))));

  const versions = new Map();
  const versionOf = url => {
    if (url.startsWith('/assets/scripts/')) return scriptVersion;
    if (!versions.has(url)) versions.set(url, fs.readFile(path.join(out, decodeURIComponent(url))).then(data => hash(data), () => null));
    return versions.get(url);
  };
  // Fonts are skipped: the preload link must match the plain address used in tokens.css.
  const link = /\b(href|src|poster)="(\/assets\/(?!fonts\/)[^"?#]+)(#[^"]*)?"/g;
  for (const file of await list(out, '.html')) {
    const html = await fs.readFile(file, 'utf8');
    const found = new Map();
    for (const [, , url] of html.matchAll(link)) found.set(url, await versionOf(url));
    await fs.writeFile(file, html.replace(link, (all, name, url, frag = '') =>
      found.get(url) ? `${name}="${url}?v=${found.get(url)}${frag}"` : all));
  }
}
