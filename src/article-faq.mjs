// Turns the "Frequently asked questions" part of an article into the shared
// click-to-open FAQ list. Works for h2/h3 headings and for bold-paragraph headings.
const plain = html => html.replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/gi, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();
const isFaqHeading = text => /^(frequently asked questions|faqs?)\s*[:?]?$/i.test(text);
const isBoldOnly = inner => /<(strong|b)\b/i.test(inner) && !plain(inner.replace(/<(strong|b)\b[^>]*>[\s\S]*?<\/\1>/gi, ''));

export function formatFaq(body) {
  if (body.includes('class="faq-list"')) return { body, faqs: readFaqs(body) };
  let heading;
  for (const m of body.matchAll(/<(h[2-4]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (isFaqHeading(plain(m[2])) && (m[1].toLowerCase() !== 'p' || isBoldOnly(m[2]))) heading = m;
  }
  if (!heading) return { body, faqs: [] };

  const start = heading.index + heading[0].length;
  const block = /\s*<(h[2-6]|p|ul|ol|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/iy;
  const items = [];
  let intro = '';
  let end = start;
  block.lastIndex = start;
  for (let m; (m = block.exec(body)); end = block.lastIndex) {
    const tag = m[1].toLowerCase();
    const text = plain(m[2]);
    if (/^(seo title|meta description|url slug)\b/i.test(text)) break;
    const bold = tag === 'p' && isBoldOnly(m[2]);
    if (/^h[3-6]$/.test(tag) || (bold && text.endsWith('?'))) {
      items.push({ question: m[2].replace(/<\/?(strong|b)\b[^>]*>/gi, '').trim(), answer: '' });
    } else if (tag === 'h2' || bold) break;
    else if (items.length) items.at(-1).answer += m[0].trim();
    else intro += m[0].trim();
  }
  // Leave the article untouched if this doesn't look like questions with answers.
  if (!items.length || items.some(item => !item.answer)) return { body, faqs: [] };

  const list = items.map(i => `<details><summary>${i.question}</summary>${i.answer}</details>`).join('\n');
  const section = `<section class="article-faq"><h2>Frequently Asked Questions</h2>${intro}<div class="faq-list">\n${list}\n</div></section>`;
  const result = body.slice(0, heading.index) + section + body.slice(end);
  return { body: result, faqs: readFaqs(section) };
}

function readFaqs(html) {
  return [...html.matchAll(/<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi)]
    .map(m => ({ question: plain(m[1]), answer: plain(m[2].replace(/<\/(p|li)>/gi, ' ')) }));
}
