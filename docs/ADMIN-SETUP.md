# Blog admin: one-time setup

The blog admin lives at **https://creativenerds.in/admin/**. The owner logs in, uploads a
Word file and a cover photo, and the article goes live in a few minutes.

```
Owner → /admin/ (PHP on Bluehost) → commits the files to GitHub (imports/incoming/)
      → GitHub Actions: Python converts Word → article, runs the site checks
      → build → FTPS upload to Bluehost → live
```

| Part | File(s) |
| --- | --- |
| Admin page (login, upload, live status) | `admin/index.php`, `admin/status.php`, `admin/lib.php` |
| Word to article converter | `scripts/import_word_posts.py` (+ `scripts/requirements.txt`) |
| Automation | `.github/workflows/deploy-bluehost.yml` |
| Word template for the owner | `admin/blog-template.docx` |

The admin folder is deployed with the rest of the site. Its two secrets (the admin password
and a GitHub token) are **not** in the repository: they live in a settings file on the
server, outside `public_html`, so they can never be downloaded.

## 1. Create a GitHub token for the admin page

1. On GitHub, click your profile photo → **Settings** → **Developer settings** →
   **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Fill in:
   - **Token name:** `creativenerds blog admin`
   - **Expiration:** 1 year (put a reminder in your calendar to renew it)
   - **Resource owner:** `cianvisiontech`
   - **Repository access:** *Only select repositories* → `CN_Test`
   - **Permissions → Repository permissions:**
     - **Contents:** Read and write
     - **Actions:** Read-only
     - (Metadata: Read-only is added automatically)
3. Click **Generate token** and copy it (it starts with `github_pat_`). You only see it once.

If the organisation requires approval for fine-grained tokens, an owner of `cianvisiontech`
must approve it under **Organization settings → Personal access tokens → Pending requests**.

## 2. Choose the admin password

1. After the next deploy, open **https://creativenerds.in/admin/**. Because the settings
   file does not exist yet, it shows a setup page.
2. Type the password the owner will use (at least 12 characters) and click
   **Make password line**. Copy the line it shows, which starts with `'password_hash' =>`.
   The password itself is never stored, only this scrambled version of it.

## 3. Create the settings file on the server

1. In cPanel, open **File Manager** and go to `/home3/fceindia/` (the folder that
   *contains* `public_html`, not inside it).
2. Click **+ Folder** and create `creativenerds-admin`.
3. Open that folder, click **+ File** and create `config.php`.
4. Right-click `config.php` → **Edit** and paste this, with your values:

```php
<?php
return [
    'password_hash' => 'PASTE THE LINE FROM STEP 2 HERE',
    'github_token'  => 'github_pat_PASTE_THE_TOKEN_FROM_STEP_1',
    'github_repo'   => 'cianvisiontech/CN_Test',
    'github_branch' => 'redesign',
    'site_url'      => 'https://creativenerds.in',
];
```

(Replace the whole `'password_hash' => '…',` line with the one you copied.)

5. Save. Then right-click `config.php` → **Change Permissions** → set it to `600`.

The full path must be `/home3/fceindia/creativenerds-admin/config.php`. The setup page
shows the exact path it is looking for.

## 4. Test it

1. Open **https://creativenerds.in/admin/** and log in.
2. Click **Download the Word template**, write a short test article, choose any photo, and
   click **Publish article**.
3. The page shows the progress: files received → converting → uploading → live.
4. When it says **Your article is live**, open it and check it. To remove a test article,
   delete its file from `content/blogs/2/` on GitHub (and its images from
   `assets/images/journal/`).

## How it behaves

- **Updating an article:** upload the fixed Word file again with the same **URL slug**.
  The article and cover are replaced.
- **Bad uploads never break the site.** If the Word file has no title, is too short, or links
  to a page that does not exist, that article is rejected, the admin page shows the reason,
  and the upload is kept in `imports/failed/` for the developer. Other articles still publish.
- **History:** every upload and its result are kept in the repository
  (`imports/log/<id>.json`), so nothing is lost.
- **Security:** one owner password with lock-out after 5 wrong tries (15 minutes), sessions
  expire after 2 hours idle, all forms are protected against cross-site requests, the admin is
  hidden from Google (`noindex` and `robots.txt`), and the GitHub token can only write to this
  one repository.

## Troubleshooting

| Admin page says | Fix |
| --- | --- |
| *Finish setting up the blog admin* | The settings file is missing, in the wrong folder, or a value is empty (step 3). |
| *GitHub said 401* | The token is wrong or expired: make a new one (step 1) and paste it into `config.php`. |
| *GitHub said 403/404* | The token is missing **Contents: Read and write** or **Actions: Read**, or is not for `CN_Test`. |
| *bigger than the server allows* | Make the photo smaller (under 15 MB) or the Word file smaller (under 20 MB). `admin/.user.ini` raises PHP's upload limit to 32 MB. |
| *uploading the website failed* | Open the **Technical details** link. The GitHub run shows which step failed (usually FTP). |

To change the password later: in `config.php` set `'password_hash' => '',` and save. The
admin page then shows the setup page again; make a new line (step 2), paste it into
`config.php` and save.
