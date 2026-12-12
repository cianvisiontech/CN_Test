<?php
/**
 * Creative Nerds blog admin.
 * The owner logs in, uploads a Word file + cover photo, and the post is published:
 * the files are committed to GitHub, GitHub Actions converts them and deploys the site to Bluehost.
 * Setup: docs/ADMIN-SETUP.md
 */
define('CN_ADMIN', true);
require __DIR__ . '/lib.php';

date_default_timezone_set('Asia/Kolkata');
header('X-Robots-Tag: noindex, nofollow');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');

$config = cn_config();
cn_start_session();

$flash = $_SESSION['flash'] ?? null;
unset($_SESSION['flash']);
$error = null;
$view = 'dashboard';

function cn_redirect(string $query = ''): void
{
    header('Location: ./' . ($query ? '?' . $query : ''), true, 303);
    exit;
}

function cn_upload_error(array $file, string $what): ?string
{
    switch ($file['error'] ?? UPLOAD_ERR_NO_FILE) {
        case UPLOAD_ERR_OK:
            return null;
        case UPLOAD_ERR_NO_FILE:
            return "Please choose the $what.";
        case UPLOAD_ERR_INI_SIZE:
        case UPLOAD_ERR_FORM_SIZE:
            return "The $what is bigger than the server allows.";
        default:
            return "The $what did not upload completely. Please try again.";
    }
}

/** Validate the form and send the files to GitHub. Returns [id, sha]. */
function cn_handle_upload(array $config): array
{
    $docx = $_FILES['docx'] ?? [];
    $cover = $_FILES['cover'] ?? [];
    if ($msg = cn_upload_error($docx, 'Word file')) {
        throw new InvalidArgumentException($msg);
    }
    if ($msg = cn_upload_error($cover, 'cover photo')) {
        throw new InvalidArgumentException($msg);
    }

    // Word file
    if (strtolower(pathinfo($docx['name'], PATHINFO_EXTENSION)) !== 'docx') {
        throw new InvalidArgumentException('The article must be a Word .docx file. In Word use File → Save As → Word Document (.docx).');
    }
    if ($docx['size'] > CN_MAX_DOCX_BYTES) {
        throw new InvalidArgumentException('The Word file is larger than 20 MB. Make the photos inside it smaller and try again.');
    }
    $docxBytes = file_get_contents($docx['tmp_name']);
    if ($docxBytes === false || substr($docxBytes, 0, 4) !== "PK\x03\x04") {
        throw new InvalidArgumentException('That file is not a valid Word .docx file.');
    }
    if (class_exists('ZipArchive')) {
        $zip = new ZipArchive();
        if ($zip->open($docx['tmp_name']) !== true || $zip->locateName('word/document.xml') === false) {
            throw new InvalidArgumentException('That file is not a valid Word .docx file.');
        }
        $zip->close();
    }

    // Cover photo
    if ($cover['size'] > CN_MAX_IMAGE_BYTES) {
        throw new InvalidArgumentException('The cover photo is larger than 15 MB.');
    }
    $info = @getimagesize($cover['tmp_name']);
    $types = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!$info || !isset($types[$info['mime']])) {
        throw new InvalidArgumentException('The cover photo must be a JPG, PNG or WEBP image.');
    }
    if ($info[0] < 800) {
        throw new InvalidArgumentException('The cover photo is too small. Use one at least 800 pixels wide (1600 is ideal).');
    }
    $coverBytes = file_get_contents($cover['tmp_name']);

    // Date and category
    $date = (string) ($_POST['date'] ?? '');
    $d = DateTime::createFromFormat('Y-m-d', $date);
    if (!$d || $d->format('Y-m-d') !== $date) {
        throw new InvalidArgumentException('Please choose a valid publish date.');
    }
    $category = (string) ($_POST['category'] ?? '');
    if (!in_array($category, CN_CATEGORIES, true)) {
        throw new InvalidArgumentException('Please choose a category.');
    }

    $id = date('Ymd-His') . '-' . bin2hex(random_bytes(3));
    $meta = [
        'date' => $date,
        'category' => $category,
        'originalFile' => cn_cut(basename($docx['name']), 150),
        'uploadedAt' => date('c'),
    ];
    $base = "imports/incoming/$id";
    $sha = cn_commit_files($config, [
        "$base/post.docx" => $docxBytes,
        "$base/cover." . $types[$info['mime']] => $coverBytes,
        "$base/meta.json" => json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n",
    ], 'Blog upload from admin: ' . cn_cut(pathinfo($docx['name'], PATHINFO_FILENAME), 80));

    return [$id, $sha];
}

// ------------------------------------------------------------------ requests

if (!$config) {
    $view = 'setup';
    $generatedHash = null;
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $pw = (string) ($_POST['new_password'] ?? '');
        if (!cn_check_csrf()) {
            $error = 'The page expired or this browser blocked the cookie. Reload the page and try again.';
        } elseif (strlen($pw) < 12) {
            $error = 'Use at least 12 characters.';
        } else {
            $generatedHash = password_hash($pw, PASSWORD_DEFAULT);
        }
    }
} elseif (!cn_logged_in()) {
    $view = 'login';
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $locked = cn_login_locked_for();
        if ($locked > 0) {
            $error = 'Too many wrong passwords. Try again in ' . ceil($locked / 60) . ' minutes.';
        } elseif (!cn_check_csrf()) {
            $error = 'The page expired. Please try again.';
        } elseif (cn_try_login($config, (string) ($_POST['password'] ?? ''))) {
            cn_redirect();
        } else {
            $error = 'That password is not correct.';
        }
    }
} else {
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $tooBig = empty($_POST) && !empty($_SERVER['CONTENT_LENGTH']);
        if ($tooBig) {
            $error = 'The files are bigger than the server allows. Make the photo or Word file smaller.';
        } elseif (!cn_check_csrf()) {
            $error = 'The page expired. Please try again.';
        } elseif (($_POST['action'] ?? '') === 'logout') {
            $_SESSION = [];
            session_destroy();
            cn_redirect();
        } elseif (($_POST['action'] ?? '') === 'upload') {
            try {
                [$id, $sha] = cn_handle_upload($config);
                cn_redirect('status=' . rawurlencode($id) . '&sha=' . rawurlencode($sha));
            } catch (InvalidArgumentException $e) {
                $error = $e->getMessage();
            } catch (Throwable $e) {
                $error = 'Could not send the files to GitHub: ' . $e->getMessage();
            }
        }
    }
    if (isset($_GET['status']) && cn_valid_upload_id((string) $_GET['status'])) {
        $view = 'status';
        $statusId = (string) $_GET['status'];
        $statusSha = preg_match('/^[a-f0-9]{40}$/', (string) ($_GET['sha'] ?? '')) ? (string) $_GET['sha'] : '';
    } else {
        $recent = [];
        try {
            $recent = cn_recent_uploads($config);
        } catch (Throwable $e) {
            $recent = [];
        }
    }
}
?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Blog admin · Creative Nerds</title>
<link rel="icon" href="/assets/images/brand/favicon.png">
<style>
  :root{--ink:#1d1b20;--muted:#6b6670;--line:#e6e1ea;--bg:#f7f5f2;--violet:#6a2bd9;--violet-dark:#4f1fa8;--ok:#127a3a;--bad:#b3261e;--warn:#9a6200}
  *{box-sizing:border-box}
  body{margin:0;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg)}
  header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 24px;background:#fff;border-bottom:1px solid var(--line)}
  header img{height:34px}
  header form{margin:0}
  main{max-width:760px;margin:32px auto;padding:0 20px}
  h1{font-size:28px;margin:0 0 6px;letter-spacing:-.02em}
  h2{font-size:19px;margin:32px 0 10px}
  p.lead{color:var(--muted);margin:0 0 24px}
  .card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:24px;margin-bottom:20px}
  label{display:block;font-weight:600;margin:18px 0 6px}
  label:first-child{margin-top:0}
  .hint{display:block;font-weight:400;color:var(--muted);font-size:14px}
  input[type=file],input[type=date],input[type=password],select{width:100%;padding:11px 12px;border:1px solid #cfc8d6;border-radius:10px;font:inherit;background:#fff}
  .row{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  @media(max-width:560px){.row{grid-template-columns:1fr}}
  button,.button{display:inline-block;border:0;border-radius:999px;padding:12px 24px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}
  .primary{background:var(--violet);color:#fff;margin-top:24px}
  .primary:hover{background:var(--violet-dark)}
  .primary[disabled]{opacity:.6;cursor:progress}
  .ghost{background:transparent;color:var(--muted);padding:8px 14px;border:1px solid var(--line)}
  .alert{border-radius:10px;padding:12px 16px;margin-bottom:20px;white-space:pre-line}
  .alert.bad{background:#fdecea;color:var(--bad)}
  .alert.ok{background:#e8f5ec;color:var(--ok)}
  ul.rules{margin:0;padding-left:20px;color:var(--muted)} ul.rules li{margin:4px 0}
  table{width:100%;border-collapse:collapse;font-size:15px} td{padding:9px 6px;border-top:1px solid var(--line)}
  .state{display:flex;gap:14px;align-items:flex-start}
  .dot{flex:none;width:14px;height:14px;border-radius:50%;margin-top:6px;background:var(--warn);animation:pulse 1.2s infinite}
  .dot.live{background:var(--ok);animation:none}.dot.failed,.dot.error{background:var(--bad);animation:none}
  @keyframes pulse{50%{opacity:.3}}
  .steps{list-style:none;padding:0;margin:18px 0 0;color:var(--muted)} .steps li{padding:4px 0} .steps li.done{color:var(--ok)} .steps li.now{color:var(--ink);font-weight:600}
  code,pre{background:#f1edf5;border-radius:6px;padding:2px 6px;font-size:14px;word-break:break-all}
  pre{padding:12px;white-space:pre-wrap}
  a{color:var(--violet)}
</style>
</head>
<body>
<header>
  <a href="./"><img src="/assets/images/brand/creative-nerds-logo.png" alt="Creative Nerds"></a>
  <?php if ($view !== 'login' && $view !== 'setup'): ?>
    <form method="post"><?= cn_csrf_field() ?><input type="hidden" name="action" value="logout"><button class="button ghost" type="submit">Log out</button></form>
  <?php endif; ?>
</header>
<main>
<?php if ($error): ?><div class="alert bad" role="alert"><?= h($error) ?></div><?php endif; ?>
<?php if ($flash): ?><div class="alert ok"><?= h($flash) ?></div><?php endif; ?>

<?php if ($view === 'setup'): ?>
  <h1>Finish setting up the blog admin</h1>
  <p class="lead">The settings file was not found or is incomplete. Your developer needs to create it once.</p>
  <div class="card">
    <p>Create this file with cPanel File Manager (it must be <strong>outside</strong> <code>public_html</code>):</p>
    <pre><?= h(cn_config_path()) ?></pre>
    <p>Full steps are in <code>docs/ADMIN-SETUP.md</code> in the GitHub repository. Use the box below to turn the owner's password into the <code>password_hash</code> line.</p>
  </div>
  <form class="card" method="post" autocomplete="off">
    <?= cn_csrf_field() ?>
    <label for="new_password">Choose the admin password <span class="hint">At least 12 characters. It is not saved here.</span></label>
    <input id="new_password" name="new_password" type="password" minlength="12" required>
    <button class="button primary" type="submit">Make password line</button>
    <?php if (!empty($generatedHash)): ?>
      <p style="margin-top:20px">Paste this line into the settings file:</p>
      <pre>'password_hash' => '<?= h($generatedHash) ?>',</pre>
    <?php endif; ?>
  </form>

<?php elseif ($view === 'login'): ?>
  <h1>Blog admin</h1>
  <p class="lead">Log in to publish a new article.</p>
  <form class="card" method="post">
    <?= cn_csrf_field() ?>
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
    <button class="button primary" type="submit">Log in</button>
  </form>

<?php elseif ($view === 'status'): ?>
  <h1>Publishing your article</h1>
  <p class="lead">This usually takes 2–4 minutes. You can keep this page open or come back later.</p>
  <div class="card">
    <div class="state"><span class="dot" id="dot"></span><div><strong id="msg">Sending to GitHub…</strong><div id="detail" class="hint"></div></div></div>
    <ul class="steps" id="steps">
      <li data-step="waiting">1. Files received</li>
      <li data-step="converting">2. Converting the Word file into a web page</li>
      <li data-step="uploading">3. Uploading to creativenerds.in</li>
      <li data-step="live">4. Live on the website</li>
    </ul>
    <p id="actions" style="margin:22px 0 0"></p>
  </div>
  <p><a href="./">← Publish another article</a></p>
  <script>
  (function(){
    var id=<?= json_encode($statusId) ?>, sha=<?= json_encode($statusSha) ?>;
    var order=['waiting','converting','uploading','live'], tries=0;
    function el(i){return document.getElementById(i)}
    function show(s){
      el('dot').className='dot '+s.state; el('msg').textContent=s.message||'';
      el('detail').textContent=s.title?('“'+s.title+'”'):'';
      var idx=order.indexOf(s.state);
      [].forEach.call(document.querySelectorAll('#steps li'),function(li,i){li.className=(s.state==='live'||i<idx)?'done':(i===idx?'now':'')});
      var a='';
      if(s.state==='live'&&s.url) a='<a class="button primary" style="margin:0" target="_blank" rel="noopener" href="'+encodeURI(s.url)+'">Open the article ↗</a>';
      if((s.state==='failed'||s.state==='error')) a='Fix the Word file and upload it again. '+(s.runUrl?'<a target="_blank" rel="noopener" href="'+encodeURI(s.runUrl)+'">Technical details</a>':'');
      el('actions').innerHTML=a;
      return s.state==='live'||s.state==='failed';
    }
    function poll(){
      tries++;
      fetch('status.php?id='+encodeURIComponent(id)+'&sha='+encodeURIComponent(sha),{credentials:'same-origin',cache:'no-store'})
        .then(function(r){return r.json()})
        .then(function(s){ if(!show(s)&&tries<180) setTimeout(poll, tries<6?4000:7000); })
        .catch(function(){ if(tries<180) setTimeout(poll,8000); });
    }
    poll();
  })();
  </script>

<?php else: ?>
  <h1>Publish a blog article</h1>
  <p class="lead">Upload the Word file and a cover photo. The article goes live on creativenerds.in in a few minutes.</p>
  <form class="card" method="post" enctype="multipart/form-data" id="upload">
    <?= cn_csrf_field() ?>
    <input type="hidden" name="action" value="upload">
    <label for="docx">Word file <span class="hint">.docx, written in the blog template layout</span></label>
    <input id="docx" name="docx" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required>
    <label for="cover">Cover photo <span class="hint">JPG, PNG or WEBP, at least 1600 px wide is best</span></label>
    <input id="cover" name="cover" type="file" accept="image/jpeg,image/png,image/webp" required>
    <div class="row">
      <div>
        <label for="date">Publish date <span class="hint">Newest date shows first</span></label>
        <input id="date" name="date" type="date" value="<?= h(date('Y-m-d')) ?>" required>
      </div>
      <div>
        <label for="category">Category <span class="hint">Shown on the article card</span></label>
        <select id="category" name="category" required>
          <?php foreach (CN_CATEGORIES as $c): ?><option><?= h($c) ?></option><?php endforeach; ?>
        </select>
      </div>
    </div>
    <button class="button primary" type="submit" id="go">Publish article</button>
  </form>
  <script>document.getElementById('upload').addEventListener('submit',function(){var b=document.getElementById('go');b.disabled=true;b.textContent='Uploading…';});</script>

  <div class="card">
    <h2 style="margin-top:0">How to write the Word file</h2>
    <ul class="rules">
      <li>First line: the <strong>title in bold</strong>.</li>
      <li>Section headings: a line that is <strong>bold all the way through</strong>.</li>
      <li>Links: select the words → <em>Insert → Link</em>. Links to creativenerds.in pages stay on the site; other links open in a new tab.</li>
      <li>FAQ: a bold line “Frequently asked questions”, then each question in bold with its answer below.</li>
      <li>At the end, a bold line <strong>SEO</strong> followed by: <strong>SEO title</strong>, <strong>Meta description</strong>, <strong>URL slug</strong>, <strong>Feature image alt text</strong>.</li>
      <li>To change a published article, fix the Word file and upload it again with the same URL slug.</li>
    </ul>
    <p style="margin-bottom:0"><a href="blog-template.docx" download>Download the Word template</a></p>
  </div>

  <?php if (!empty($recent)): ?>
  <div class="card">
    <h2 style="margin-top:0">Recent uploads</h2>
    <table><?php foreach ($recent as $rid): ?>
      <tr><td><?= h(substr($rid, 6, 2) . '/' . substr($rid, 4, 2) . '/' . substr($rid, 0, 4) . ' ' . substr($rid, 9, 2) . ':' . substr($rid, 11, 2)) ?></td>
          <td style="text-align:right"><a href="?status=<?= h(rawurlencode($rid)) ?>">View result</a></td></tr>
    <?php endforeach; ?></table>
  </div>
  <?php endif; ?>
<?php endif; ?>
</main>
</body>
</html>
