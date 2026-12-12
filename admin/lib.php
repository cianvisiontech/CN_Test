<?php
/**
 * Shared helpers for the blog admin: configuration, login, CSRF and the GitHub API.
 * This file is never opened directly (see admin/.htaccess).
 *
 * Secrets live OUTSIDE the website folder, in:
 *   /home3/fceindia/creativenerds-admin/config.php
 * (three folders above this file), so they can never be downloaded.
 */

if (!defined('CN_ADMIN')) {
    http_response_code(403);
    exit;
}

const CN_CATEGORIES = ['Marketing', 'Social Media', 'Search', 'Brand Strategy', 'Website', 'Performance Marketing'];
const CN_MAX_DOCX_BYTES = 20 * 1024 * 1024;
const CN_MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const CN_SESSION_IDLE_SECONDS = 2 * 60 * 60;
const CN_MAX_FAILED_LOGINS = 5;
const CN_LOCKOUT_SECONDS = 15 * 60;
const CN_DEPLOY_WORKFLOW = 'deploy-bluehost.yml';

function cn_config_path(): string
{
    $env = getenv('CN_ADMIN_CONFIG');
    if ($env) {
        return $env;
    }
    return dirname(__DIR__, 3) . '/creativenerds-admin/config.php';
}

function cn_config(): ?array
{
    static $config = null;
    if ($config !== null) {
        return $config ?: null;
    }
    $path = cn_config_path();
    $loaded = is_file($path) ? include $path : null;
    $config = is_array($loaded) ? $loaded : [];
    $config += [
        'github_repo' => 'cianvisiontech/CN_Test',
        'github_branch' => 'redesign',
        'site_url' => 'https://creativenerds.in',
    ];
    $ready = !empty($config['password_hash']) && !empty($config['github_token']);
    if (!$ready) {
        $config = [];
        return null;
    }
    return $config;
}

function h($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

// ------------------------------------------------------------------ session + login

function cn_start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    // Keep admin sessions in our own private folder (next to config.php, outside public_html).
    // The host's default session folder does not keep data on this account.
    $sessionDir = dirname(cn_config_path()) . '/sessions';
    if (!is_dir($sessionDir)) {
        @mkdir($sessionDir, 0700, true);
    }
    if (is_dir($sessionDir) && is_writable($sessionDir)) {
        session_save_path($sessionDir);
    }
    $secure = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    session_name('cnadmin');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/admin/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
    if (!empty($_SESSION['last_seen']) && time() - $_SESSION['last_seen'] > CN_SESSION_IDLE_SECONDS) {
        $_SESSION = [];
        session_regenerate_id(true);
    }
    $_SESSION['last_seen'] = time();
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
}

function cn_logged_in(): bool
{
    return !empty($_SESSION['user']);
}

function cn_csrf_field(): string
{
    return '<input type="hidden" name="csrf" value="' . h($_SESSION['csrf']) . '">';
}

function cn_check_csrf(): bool
{
    return isset($_POST['csrf']) && is_string($_POST['csrf']) && hash_equals($_SESSION['csrf'], $_POST['csrf']);
}

function cn_lock_file(): string
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    return rtrim(sys_get_temp_dir(), '/\\') . '/cnadmin-login-' . hash('sha256', $ip) . '.json';
}

function cn_login_locked_for(): int
{
    $file = cn_lock_file();
    if (!is_file($file)) {
        return 0;
    }
    $data = json_decode((string) @file_get_contents($file), true) ?: [];
    if (($data['count'] ?? 0) >= CN_MAX_FAILED_LOGINS) {
        $left = ($data['last'] ?? 0) + CN_LOCKOUT_SECONDS - time();
        if ($left > 0) {
            return $left;
        }
        @unlink($file);
    }
    return 0;
}

function cn_record_login(bool $success): void
{
    $file = cn_lock_file();
    if ($success) {
        @unlink($file);
        return;
    }
    $data = is_file($file) ? (json_decode((string) @file_get_contents($file), true) ?: []) : [];
    $data['count'] = ($data['count'] ?? 0) + 1;
    $data['last'] = time();
    @file_put_contents($file, json_encode($data), LOCK_EX);
}

function cn_try_login(array $config, string $password): bool
{
    $ok = password_verify($password, $config['password_hash']);
    cn_record_login($ok);
    if ($ok) {
        session_regenerate_id(true);
        $_SESSION['user'] = 'owner';
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    } else {
        sleep(1);
    }
    return $ok;
}

// ------------------------------------------------------------------ GitHub API

class CnGitHubError extends RuntimeException
{
}

function cn_github(array $config, string $method, string $path, ?array $body = null): array
{
    $url = 'https://api.github.com' . $path;
    $ch = curl_init($url);
    $headers = [
        'Accept: application/vnd.github+json',
        'Authorization: Bearer ' . $config['github_token'],
        'User-Agent: creativenerds-blog-admin',
        'X-GitHub-Api-Version: 2022-11-28',
    ];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 120,
        CURLOPT_CONNECTTIMEOUT => 15,
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    if ($raw === false) {
        throw new CnGitHubError('Could not reach GitHub: ' . $error);
    }
    $data = json_decode($raw, true);
    return ['status' => $status, 'data' => is_array($data) ? $data : []];
}

function cn_github_ok(array $config, string $method, string $path, ?array $body = null): array
{
    $res = cn_github($config, $method, $path, $body);
    if ($res['status'] < 200 || $res['status'] >= 300) {
        $msg = $res['data']['message'] ?? 'unknown error';
        if ($res['status'] === 401) {
            $msg = 'the GitHub token is wrong or has expired';
        } elseif ($res['status'] === 403 || $res['status'] === 404) {
            $msg .= ' (check the token has Contents: read and write, and Actions: read, on this repository)';
        }
        throw new CnGitHubError("GitHub said {$res['status']}: {$msg}");
    }
    return $res['data'];
}

/**
 * Commit several files to the branch in ONE commit (so the deploy runs once, with all files present).
 * $files: ['repo/path' => 'raw bytes', ...]. Returns the new commit SHA.
 */
function cn_commit_files(array $config, array $files, string $message): string
{
    $repo = '/repos/' . $config['github_repo'];
    $branch = rawurlencode($config['github_branch']);

    $blobs = [];
    foreach ($files as $path => $bytes) {
        $blob = cn_github_ok($config, 'POST', "$repo/git/blobs", [
            'content' => base64_encode($bytes),
            'encoding' => 'base64',
        ]);
        $blobs[] = ['path' => $path, 'mode' => '100644', 'type' => 'blob', 'sha' => $blob['sha']];
    }

    for ($attempt = 1; $attempt <= 3; $attempt++) {
        $ref = cn_github_ok($config, 'GET', "$repo/git/ref/heads/$branch");
        $parent = $ref['object']['sha'];
        $parentCommit = cn_github_ok($config, 'GET', "$repo/git/commits/$parent");
        $tree = cn_github_ok($config, 'POST', "$repo/git/trees", [
            'base_tree' => $parentCommit['tree']['sha'],
            'tree' => $blobs,
        ]);
        $commit = cn_github_ok($config, 'POST', "$repo/git/commits", [
            'message' => $message,
            'tree' => $tree['sha'],
            'parents' => [$parent],
        ]);
        $update = cn_github($config, 'PATCH', "$repo/git/refs/heads/$branch", [
            'sha' => $commit['sha'],
            'force' => false,
        ]);
        if ($update['status'] >= 200 && $update['status'] < 300) {
            return $commit['sha'];
        }
        if ($update['status'] !== 422) { // 422 = branch moved meanwhile: try again on top of it
            throw new CnGitHubError('GitHub refused the upload: ' . ($update['data']['message'] ?? $update['status']));
        }
    }
    throw new CnGitHubError('The branch kept changing during upload. Please try again in a minute.');
}

/** Read a small text file from the branch, or null if it does not exist yet. */
function cn_read_repo_file(array $config, string $path): ?string
{
    $res = cn_github($config, 'GET', '/repos/' . $config['github_repo'] . '/contents/' . str_replace('%2F', '/', rawurlencode($path)) . '?ref=' . rawurlencode($config['github_branch']));
    if ($res['status'] === 404) {
        return null;
    }
    if ($res['status'] !== 200 || !isset($res['data']['content'])) {
        throw new CnGitHubError('Could not read ' . $path . ' from GitHub (' . $res['status'] . ').');
    }
    return base64_decode($res['data']['content']);
}

/** Newest upload IDs that have a result log, newest first. */
function cn_recent_uploads(array $config, int $limit = 10): array
{
    $res = cn_github($config, 'GET', '/repos/' . $config['github_repo'] . '/contents/imports/log?ref=' . rawurlencode($config['github_branch']));
    if ($res['status'] !== 200) {
        return [];
    }
    $ids = [];
    foreach ($res['data'] as $item) {
        if (($item['type'] ?? '') === 'file' && substr($item['name'], -5) === '.json') {
            $ids[] = substr($item['name'], 0, -5);
        }
    }
    rsort($ids);
    return array_slice($ids, 0, $limit);
}

/** Shorten text without breaking a UTF-8 character (mbstring may be missing). */
function cn_cut(string $text, int $chars): string
{
    if (function_exists('mb_substr')) {
        return mb_substr($text, 0, $chars, 'UTF-8');
    }
    return preg_match('/^.{0,' . $chars . '}/us', $text, $m) ? $m[0] : '';
}

function cn_valid_upload_id(string $id): bool
{
    return (bool) preg_match('/^\d{8}-\d{6}-[a-f0-9]{6}$/', $id);
}
