// Removes .html from every internal page address in the built site (menus, article links,
// canonical, Open Graph, schema, sitemap). Files keep their names; .htaccess maps
// /services to services.html and forwards the old .html addresses.
// Source files and admin uploads may therefore keep writing /page.html.
import fs from 'node:fs/promises';
import path from 'node:path';

const clean = page => page.replace(/(^|\/)index\.html$/i, '$1').replace(/\.html$/i, '');

export async function cleanUrls(out, base) {
  const host = new URL(base).host.replace(/\./g, '\\.');
  // Quoted site paths: href="/page.html" and the services slider's JSON data.
  const link = /(")(\/(?!\/)[^"?#\s<>]*\.html)(?=["?#])/gi;
  const absolute = new RegExp(`https?://(?:www\\.)?${host}(/[^"'<>\\s?#]*\\.html)(?=["'<>\\s?#])`, 'gi');
  const entries = await fs.readdir(out, { withFileTypes: true, recursive: true });
  await Promise.all(entries.filter(e => e.isFile() && (e.name.endsWith('.html') || e.name === 'sitemap.xml')).map(async e => {
    const file = path.join(e.parentPath ?? e.path, e.name);
    const text = await fs.readFile(file, 'utf8');
    await fs.writeFile(file, text
      .replace(absolute, (_, page) => base + clean(page))
      .replace(link, (_, start, page) => start + clean(page)));
  }));
}
