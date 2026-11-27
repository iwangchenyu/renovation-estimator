<?php
/**
 * 小程序照片上传：需微信登录令牌；文件名随机；记录归属 openid。
 * 仅接受 jpg/png/webp，且用 getimagesize 校验真实图片内容。
 */

require __DIR__ . '/lib/mp-auth.php';
require __DIR__ . '/lib/mp-sec.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    mp_json(['ok' => 0, 'msg' => 'only POST allowed'], 405);
}

try {
    $conf = require __DIR__ . '/private/config.php';
    $auth = mp_verify_token($conf, isset($_POST['token']) ? trim((string)$_POST['token']) : '');
    if (!$auth) {
        mp_json(['ok' => 0, 'msg' => 'unauthorized'], 401);
    }

    if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
        mp_json(['ok' => 0, 'msg' => 'file required'], 400);
    }
    $file = $_FILES['file'];
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        mp_json(['ok' => 0, 'msg' => 'upload failed'], 400);
    }
    if (($file['size'] ?? 0) > 5 * 1024 * 1024) {
        mp_json(['ok' => 0, 'msg' => 'file too large'], 413);
    }
    if (!is_uploaded_file($file['tmp_name'])) {
        mp_json(['ok' => 0, 'msg' => 'invalid upload'], 400);
    }

    $pid = isset($_POST['pid']) ? trim((string)$_POST['pid']) : '';
    if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
        mp_json(['ok' => 0, 'msg' => 'pid invalid'], 400);
    }
    $node = isset($_POST['node']) ? trim((string)$_POST['node']) : '';
    $node = substr(preg_replace('/[^A-Za-z0-9_-]/', '', $node), 0, 32);

    $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
    $allowed = [
        'jpg'  => IMAGETYPE_JPEG,
        'jpeg' => IMAGETYPE_JPEG,
        'png'  => IMAGETYPE_PNG,
        'webp' => IMAGETYPE_WEBP,
    ];
    if (!isset($allowed[$ext])) {
        mp_json(['ok' => 0, 'msg' => 'only jpg/png/webp allowed'], 400);
    }
    $imageInfo = @getimagesize($file['tmp_name']);
    if ($imageInfo === false || $imageInfo[2] !== $allowed[$ext]) {
        mp_json(['ok' => 0, 'msg' => 'not a valid image'], 400);
    }

    $pdo = new PDO($conf['dsn'], $conf['user'], $conf['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    ]);

    // 归属校验：项目按 openid 记账（api.php push/pull 同口径）。
    // client_id 会随换机/重装变化，不能拿它判归属，否则师傅会 403 自己的项目。
    // 只拒绝「这个 pid 已挂在别人 openid 下」；表里还没有该 pid 时放行（先拍照后同步）。
    $chk = $pdo->prepare(
        "SELECT 1 FROM projects
         WHERE pid = ? AND account_type = 'openid' AND account <> ?
         LIMIT 1"
    );
    $chk->execute([$pid, $auth['oid']]);
    if ($chk->fetchColumn()) {
        mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
    }

    // 用户存储配额：单用户上限 500MB，防止存储滥用
    $quotaStmt = $pdo->prepare(
        "SELECT COALESCE(SUM(size), 0) as total_size FROM photos
         WHERE openid = ?"
    );
    $quotaStmt->execute([$auth['oid']]);
    $totalSize = (int)$quotaStmt->fetchColumn();
    $QUOTA_LIMIT = 500 * 1024 * 1024; // 500MB
    if ($totalSize >= $QUOTA_LIMIT) {
        mp_json(['ok' => 0, 'msg' => '存储配额已满（500MB），请清理后重试'], 413);
    }

    $dir = __DIR__ . '/uploads/' . date('Y') . '/' . date('m');
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
        mp_json(['ok' => 0, 'msg' => 'storage unavailable'], 500);
    }
    if (!is_writable($dir)) {
        mp_json(['ok' => 0, 'msg' => 'storage unavailable'], 500);
    }

    $name = date('YmdHis') . '_' . bin2hex(random_bytes(8)) . '.' . ($ext === 'jpeg' ? 'jpg' : $ext);
    $dest = $dir . '/' . $name;
    if (!move_uploaded_file($file['tmp_name'], $dest)) {
        mp_json(['ok' => 0, 'msg' => 'save failed'], 500);
    }
    @chmod($dest, 0644);

    // 内容安全：只在微信明确判定违规时才删除并拒绝，接口不可用一律放行
    if (empty($conf['sec_img_disabled'])) {
        $sec = mp_img_sec_check($conf, $dest);
        if (!empty($sec['risky'])) {
            @unlink($dest);
            error_log('mp upload blocked by img_sec_check pid=' . $pid . ' openid=' . $auth['oid']);
            mp_json(['ok' => 0, 'msg' => '图片未通过内容安全检测'], 403);
        }
    }

    $path = '/uploads/' . date('Y') . '/' . date('m') . '/' . $name;
    // size 用于服务端存储统计与配额判断（字段与唯一键 2026-10-27 已加）
    $size = @filesize($dest);
    if ($size === false) {
        $size = 0;
    }
    $stmt = $pdo->prepare(
        'INSERT INTO photos (client_id, openid, pid, node, path, size, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NOW())'
    );
    $stmt->execute([$auth['cid'], $auth['oid'], $pid, $node, $path, $size]);

    // 域名原先写死，换域名要改三个地方（api.js / quote.js / 这里）。
    // 改成优先读配置，private/config.php 加一行 base_url 即可统一。
    $baseUrl = !empty($conf['base_url']) ? rtrim((string)$conf['base_url'], '/') : 'https://app.mqs.net';
    mp_json(['ok' => 1, 'url' => $baseUrl . $path]);

} catch (Throwable $e) {
    error_log('mp upload error: ' . $e->getMessage());
    if (isset($dest) && is_file($dest)) {
        @unlink($dest);
    }
    mp_json(['ok' => 0, 'msg' => 'server error'], 500);
}
