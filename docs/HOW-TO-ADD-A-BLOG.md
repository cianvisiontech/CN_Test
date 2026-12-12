# How to add a blog post

**Easiest way:** use the blog admin at https://creativenerds.in/admin/ and upload the Word
file and cover photo. See [ADMIN-SETUP.md](ADMIN-SETUP.md). The steps below are the manual
way, for developers.

Pushing to the `redesign` branch publishes the site to Bluehost automatically
(see `.github/workflows/deploy-bluehost.yml`). A new post needs two files.

## 1. The cover image

Put it in `assets/images/journal/`, named after the post, e.g.
`assets/images/journal/my-new-post-cover.webp` (`.webp`, `.png` or `.jpg`).
Any other photo you use inside the article goes in the same folder.

## 2. The article

Copy `content/blogs/2/how-to-turn-instagram-followers-into-paying-customers.html`
to `content/blogs/2/<your-slug>.html` and change:

| Meta tag | What to put |
| --- | --- |
| `cn:title` | Article title (shown as the H1) |
| `cn:slug` | Same as the file name, without `.html` |
| `cn:url` | `/blogs/2/<your-slug>.html` |
| `cn:description` + `description` | Meta description (under ~155 characters) |
| `cn:date` | Publish date, `YYYY-MM-DD` — newest date shows first on the Journal |
| `cn:image` / `cn:imageAlt` | `/assets/images/journal/<file>` and its alt text |
| `cn:seoTitle` | Browser/Google title |
| `cn:faq` | Optional FAQ list for Google rich results (JSON, quotes written as `&quot;`) |

Then replace everything between `<body>` and `</body>` with the article:

- Section headings: `<h2>…</h2>`, FAQ questions: `<h3>…</h3>`
- Paragraphs: `<p>…</p>`, lists: `<ul><li>…</li></ul>` or `<ol>`
- **Internal link** (to our own pages): `<a href="/services/brand-strategy.html">brand strategy service</a>`
- **External link** (other websites): `<a href="https://example.com/page" target="_blank" rel="noopener noreferrer">source name</a>`
- Image inside the article: `<img src="/assets/images/journal/<file>" alt="what it shows">`

Do not repeat the title at the top of the body; the page adds it.

## 3. Check and publish

```sh
npm run build
npm run check
npm run dev      # preview at http://127.0.0.1:4175/blogs.html
git add .
git commit -m "Add blog: <title>"
git push
```

Watch the **Actions** tab on GitHub: a green tick on "Deploy to Bluehost" means it is live.
If `npm run check` reports a broken link, fix it before pushing — the deploy stops on errors.
