<?php
/**
 * JSON status of one upload, polled by the admin page every few seconds.
 * GET ?id=<upload id>&sha=<commit sha>
 */
define('CN_ADMIN', true);
require __DIR__ . '/lib.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

function cn_reply(array $data, int $code = 200): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

$config = cn_config();
cn_start_session();
if (!$config || !cn_logged_in()) {
    cn_reply(['state' => 'error', 'message' => 'Please log in again.'], 401);
}

$id = isset($_GET['id']) ? (string) $_GET['id'] : '';
$sha = isset($_GET['sha']) ? (string) $_GET['sha'] : '';
if (!cn_valid_upload_id($id) || ($sha !== '' && !preg_match('/^[a-f0-9]{40}$/', $sha))) {
    cn_reply(['state' => 'error', 'message' => 'Unknown upload.'], 400);
}
session_write_close(); // don't block other tabs while we call GitHub

try {
    $logRaw = cn_read_repo_file($config, "imports/log/$id.json");
    $log = $logRaw ? json_decode($logRaw, true) : null;

    $run = null;
    if ($sha !== '') {
        $runs = cn_github_ok($config, 'GET', '/repos/' . $config['github_repo'] . '/actions/workflows/' . CN_DEPLOY_WORKFLOW . '/runs?per_page=1&head_sha=' . $sha);
        $run = $runs['workflow_runs'][0] ?? null;
    }
    $runUrl = $run['html_url'] ?? null;
    $site = rtrim($config['site_url'], '/');

    if ($log && ($log['status'] ?? '') === 'failed') {
        cn_reply(['state' => 'failed', 'message' => $log['error'] ?? 'The Word file could not be converted.', 'runUrl' => $runUrl]);
    }
    $postUrl = ($log && !empty($log['url'])) ? $site . $log['url'] : null;
    $title = $log['title'] ?? null;

    if ($sha === '') { // opened from the "recent uploads" list: we only know the conversion result
        cn_reply(['state' => $log ? 'live' : 'waiting', 'message' => $log ? 'Published.' : 'Not processed yet.', 'url' => $postUrl, 'title' => $title]);
    }
    if (!$run) {
        cn_reply(['state' => 'waiting', 'message' => 'Waiting for GitHub to start…']);
    }
    if (($run['status'] ?? '') !== 'completed') {
        if ($log) {
            cn_reply(['state' => 'uploading', 'message' => 'Article ready. Uploading to the website…', 'title' => $title, 'runUrl' => $runUrl]);
        }
        $label = ($run['status'] ?? '') === 'queued' ? 'Queued on GitHub…' : 'Converting your Word file…';
        cn_reply(['state' => 'converting', 'message' => $label, 'runUrl' => $runUrl]);
    }
    if (($run['conclusion'] ?? '') === 'success' && $log) {
        cn_reply(['state' => 'live', 'message' => 'Your article is live.', 'url' => $postUrl, 'title' => $title, 'runUrl' => $runUrl]);
    }
    if ($log && ($log['status'] ?? '') === 'published') {
        cn_reply(['state' => 'failed', 'message' => 'The article was converted, but uploading the website failed. Ask your developer to check the GitHub run.', 'runUrl' => $runUrl]);
    }
    cn_reply(['state' => 'failed', 'message' => 'Publishing stopped before your article was converted. Ask your developer to check the GitHub run.', 'runUrl' => $runUrl]);
} catch (Throwable $e) {
    cn_reply(['state' => 'error', 'message' => $e->getMessage()], 502);
}
