<?php
/**
 * app.mqs.net 小程序 API
 * 动作：ping / login / push / pull / delete_project / calc_quote
 * 身份：微信 code2session -> HMAC 令牌；push/pull/delete 仅认令牌中的 openid。
 */

require __DIR__ . '/lib/mp-auth.php';
require __DIR__ . '/lib/mp-sec.php';
require __DIR__ . '/lib/mp-merge.php';

// 简易限流：按「动作 + IP」分桶计数，落在 /tmp（open_basedir 已放行）。
// 用于挡住脚本连发，nginx 层再加 limit_req 会更稳，这里是应用侧兜底。
function mp_rate_limit($bucket, $max, $windowSec)
{
    $ip  = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : 'unknown';
    $key = preg_replace('/[^a-zA-Z0-9_.-]/', '_', $bucket . '_' . $ip);
    $dir = sys_get_temp_dir() . '/mp-rate';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    $file = $dir . '/' . $key . '.json';
    $now  = time();
    $hits = [];
    if (is_file($file)) {
        $decoded = @json_decode((string)@file_get_contents($file), true);
        if (is_array($decoded)) {
            $hits = $decoded;
        }
    }
    $kept = [];
    foreach ($hits as $t) {
        if (is_numeric($t) && ($now - (int)$t) < $windowSec) {
            $kept[] = (int)$t;
        }
    }
    if (count($kept) >= $max) {
        return false;
    }
    $kept[] = $now;
    @file_put_contents($file, json_encode($kept), LOCK_EX);
    return true;
}

// 价格表缓存：4 表 JOIN 结果按「价格版本 + 公司」分桶缓存 1 小时。
// 全局调价递增 MP_PRICE_VERSION；公司单项价调价时清掉该公司的缓存文件。
// 公司只能覆盖单价，不能覆盖项目与空间挂载，避免把计价结构改乱。
function mp_price_cache_file($companyId = 'default')
{
    return sys_get_temp_dir() . '/mp-prices-' . MP_PRICE_VERSION . '-' . mp_company_id($companyId) . '.json';
}

function mp_price_cache_clear($companyId = 'default')
{
    $file = mp_price_cache_file($companyId);
    if (is_file($file)) {
        @unlink($file);
    }
}

function mp_price_rows(PDO $pdo, $companyId = 'default')
{
    $companyId = mp_company_id($companyId);
    $file = mp_price_cache_file($companyId);
    if (is_file($file) && (time() - filemtime($file)) < 3600) {
        $cached = @json_decode((string)@file_get_contents($file), true);
        if (is_array($cached)) {
            return $cached;
        }
    }
    ensure_company_item_price($pdo);
    $stmt = $pdo->prepare("
        SELECT rt.id as room_id, rt.name as room_name,
               c.id as cat_id, c.name as cat_name,
               i.id as item_id, i.name as item_name,
               COALESCE(cip.price, i.price) as price,
               i.price as base_price,
               CASE WHEN cip.price IS NULL THEN 0 ELSE 1 END as price_custom,
               i.factor_type, i.description
        FROM roomtype_category_item rci
        JOIN room_types rt ON rci.roomtype_id = rt.id
        JOIN categories c ON rci.category_id = c.id
        JOIN items i ON rci.item_id = i.id
        LEFT JOIN company_item_price cip ON cip.item_id = i.id AND cip.company_id = ?
        ORDER BY rt.sort_order, c.id, i.id
    ");
    $stmt->execute([$companyId]);
    $rows = $stmt->fetchAll();
    @file_put_contents($file, json_encode($rows, JSON_UNESCAPED_UNICODE), LOCK_EX);
    return $rows;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    mp_json(['ok' => 0, 'msg' => 'only POST allowed'], 405);
}

$raw = file_get_contents('php://input');
if ($raw === false || strlen($raw) > 12 * 1024 * 1024) {
    mp_json(['ok' => 0, 'msg' => 'request too large'], 413);
}
$body = json_decode($raw, true);
if (!is_array($body)) {
    mp_json(['ok' => 0, 'msg' => 'invalid json body'], 400);
}

// 价格表版本：随数据库价格表调整同步递增，便于回溯历史报价口径。
define('MP_PRICE_VERSION', '2026.11.8');

$action = isset($body['action']) ? trim((string)$body['action']) : '';
if ($action === '') {
    mp_json(['ok' => 0, 'msg' => 'action required'], 400);
}

try {
    // 限流放在建库连接之前：被拦下的请求不该再消耗一次数据库连接。
    // ping 不设限（健康检查用），其余按动作分桶。
    $mpLimits = [
        'login'          => [10, 60],
        'push'           => [30, 60],
        'pull'           => [30, 60],
        'calc_quote'     => [30, 60],
        'delete_project' => [20, 60],
        'delete_account' => [3, 60],
        'share_project'  => [20, 60],
        'list_item_prices' => [30, 60],
        'set_item_price'   => [30, 60],
        'get_company_settings' => [60, 60],
        'save_company_settings' => [30, 60],
        'get_company_team' => [60, 60],
        'create_company_invite' => [10, 60],
        'revoke_company_invite' => [10, 60],
        'get_invite_info' => [30, 60],
        'join_company' => [10, 60],
        'leave_company' => [5, 60],
        'set_member_admin' => [20, 60],
        'remove_member' => [20, 60],
        'update_my_name' => [10, 60],
        // 业主表态：免登录接口，按小时限得更严，避免被脚本刷
        'submit_feedback' => [10, 3600],
        'list_feedback'   => [30, 60],
        'read_feedback'   => [30, 60],
    ];
    if (isset($mpLimits[$action])) {
        if (!mp_rate_limit($action, $mpLimits[$action][0], $mpLimits[$action][1])) {
            mp_json(['ok' => 0, 'msg' => 'too many requests'], 429);
        }
    }

    $conf = require __DIR__ . '/private/config.php';
    $pdo  = new PDO($conf['dsn'], $conf['user'], $conf['pass'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);

    switch ($action) {

        case 'ping':
            mp_json(['ok' => 1, 'msg' => 'pong']);

        case 'login':
            $clientId = isset($body['client_id']) ? trim((string)$body['client_id']) : '';
            $code     = isset($body['code']) ? trim((string)$body['code']) : '';
            if ($clientId === '' || !preg_match('/^[A-Za-z0-9_-]{6,64}$/', $clientId)) {
                mp_json(['ok' => 0, 'msg' => 'client_id invalid'], 400);
            }
            if ($code === '') {
                mp_json(['ok' => 0, 'msg' => 'code required'], 400);
            }

            $wx = code2session($conf, $code);
            if (empty($wx['openid'])) {
                error_log('mp login failed: ' . json_encode([
                    'errcode' => isset($wx['errcode']) ? $wx['errcode'] : null,
                    'errmsg'  => isset($wx['errmsg']) ? $wx['errmsg'] : 'unknown',
                ], JSON_UNESCAPED_UNICODE));
                mp_json(['ok' => 0, 'msg' => 'wechat login failed'], 401);
            }

            $openid = (string)$wx['openid'];
            ensureClient($pdo, $clientId, $openid);

            $token = mp_issue_token($conf, $clientId, $openid);
            mp_json([
                'ok'      => 1,
                'token'   => $token,
                'expires' => time() + 2592000,
                // 稳定标识：由 openid 派生，换设备不变、不暴露 openid 本身。
                // 客户端据此判断"这台设备上次登录的是不是当前微信"。
                'uid'     => substr(hash('sha256', 'mp-uid|' . $openid), 0, 16),
            ]);

        case 'push':
            $auth = require_auth($conf, $body);
            $projects = isset($body['projects']) ? $body['projects'] : null;
            if (!is_array($projects)) {
                mp_json(['ok' => 0, 'msg' => 'projects array required'], 400);
            }
            if (count($projects) > 500) {
                mp_json(['ok' => 0, 'msg' => 'too many projects'], 413);
            }

            // 先送检、再开事务。msgSecCheck 是同步外呼（单次 6s，v2 失败退 v1
            // 等于 12s，一个请求最多 20 项），放在 FOR UPDATE 的锁窗口里，
            // 微信一抖动就变成分钟级持锁：其他设备 push 阻塞或死锁，
            // nginx 60s 先返 504 而 PHP 还在跑，整批同步静默丢失。
            // 送检只看客户端这次提交的内容；云端合进来的旧分区在它自己
            // 那次 push 时已经检过，不必每次重检，也不该由它拦下新提交。
            $blocked = [];
            $secChecked = 0;
            $secMemo = [];
            $toWrite = [];
            foreach ($projects as $project) {
                if (!is_array($project) || empty($project['pid'])) {
                    continue;
                }
                $pid = (string)$project['pid'];
                if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                    continue;
                }
                // 文本安全检测：同一请求最多送检 20 个，重复文本直接复用结果
                if (empty($conf['sec_msg_disabled']) && $secChecked < 20) {
                    $text = mp_project_text($project);
                    if ($text !== '') {
                        $key = md5($text);
                        if (!array_key_exists($key, $secMemo)) {
                            $secChecked++;
                            $secMemo[$key] = mp_msg_sec_check($conf, $text, $auth['oid']);
                        }
                        if (!empty($secMemo[$key]['risky'])) {
                            $blocked[] = $pid;
                            error_log('mp push blocked by msg_sec_check pid=' . $pid . ' openid=' . $auth['oid']);
                            continue;
                        }
                    }
                }
                $toWrite[] = ['pid' => $pid, 'project' => $project];
            }

            $stmt = $pdo->prepare(
                'INSERT INTO projects (account_type, account, client_id, pid, data, updated_at, created_at)
                 VALUES (\'openid\', :oid, :cid, :pid, :data, NOW(), NOW())
                 ON DUPLICATE KEY UPDATE
                   data = VALUES(data),
                   client_id = VALUES(client_id),
                   updated_at = NOW()'
            );

            $pdo->beginTransaction();
            $n = 0;
            $bytes = 0;
            // 分区保护：写之前先读一次云端的旧版本，避免旧的分区盖掉新的。
            // 必须是锁定读：RR 隔离级别下普通 SELECT 走快照，两台设备并发时
            // 都会读到同一份旧预像，后提交的把先提交的静默丢掉。
            // 事务内只做数据库操作，不得有任何外呼。
            $selOld = $pdo->prepare(
                'SELECT data FROM projects
                 WHERE account_type = \'openid\' AND account = ? AND pid = ? LIMIT 1 FOR UPDATE'
            );
            foreach ($toWrite as $item) {
                $pid = $item['pid'];
                $project = $item['project'];

                // 多设备互相覆盖的兜底：云端分区更新时保留云端那份
                if (empty($conf['merge_disabled'])) {
                    $selOld->execute([$auth['oid'], $pid]);
                    $oldJson = $selOld->fetchColumn();
                    if (is_string($oldJson) && $oldJson !== '') {
                        $oldData = json_decode($oldJson, true);
                        if (is_array($oldData)) {
                            $project = mp_protect_sections($oldData, $project);
                        }
                    }
                }

                $encoded = json_encode($project, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                if ($encoded === false) {
                    continue;
                }
                $bytes += strlen($encoded);
                if ($bytes > 10 * 1024 * 1024) {
                    $pdo->rollBack();
                    mp_json(['ok' => 0, 'msg' => 'projects too large'], 413);
                }

                $stmt->execute([
                    ':oid'  => $auth['oid'],
                    ':cid'  => $auth['cid'],
                    ':pid'  => $pid,
                    ':data' => $encoded,
                ]);
                $n++;
            }
            $pdo->commit();
            mp_json(['ok' => 1, 'synced' => $n, 'blocked' => $blocked]);

        case 'pull':
            $auth = require_auth($conf, $body);
            // 增量拉取：客户端传 since={pid:timestamp}，只返回有变化的项目
            $since = isset($body['since']) && is_array($body['since']) ? $body['since'] : null;

            $stmt = $pdo->prepare(
                'SELECT pid, data, updated_at FROM projects
                 WHERE account_type = \'openid\' AND account = :oid
                 ORDER BY updated_at DESC'
            );
            $stmt->execute([':oid' => $auth['oid']]);

            $projects = [];
            $seen = [];
            foreach ($stmt->fetchAll() as $row) {
                if (isset($seen[$row['pid']])) {
                    continue;
                }
                $seen[$row['pid']] = 1;

                // 增量过滤：如果客户端有这个 pid 的时间戳，且云端不更新，就跳过
                if ($since !== null && isset($since[$row['pid']])) {
                    $clientTime = strtotime($since[$row['pid']]);
                    $serverTime = strtotime($row['updated_at']);
                    if ($clientTime !== false && $serverTime !== false && $serverTime <= $clientTime) {
                        continue;
                    }
                }

                $decoded = json_decode($row['data'], true);
                if (is_array($decoded)) {
                    $decoded['pid']       = $row['pid'];
                    $decoded['cloudTime'] = $row['updated_at'];
                    $projects[] = $decoded;
                }
            }
            mp_json(['ok' => 1, 'projects' => $projects]);

        case 'share_project':
            $auth = require_auth($conf, $body);
            $pid = isset($body['pid']) ? trim((string)$body['pid']) : '';
            if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                mp_json(['ok' => 0, 'msg' => 'pid invalid'], 400);
            }
            $stmt = $pdo->prepare(
                'SELECT pid FROM projects
                 WHERE account_type = \'openid\' AND account = :oid AND pid = :pid LIMIT 1'
            );
            $stmt->execute([':oid' => $auth['oid'], ':pid' => $pid]);
            if (!$stmt->fetchColumn()) {
                // 404 会被站点错误页替换为 HTML，这里用 400 保证客户端拿到 JSON 提示
                mp_json(['ok' => 0, 'msg' => '项目还未同步到云端，请先同步'], 400);
            }
            // 装修工期常见 45~60 天，7 天链接撑不到竣工；
            // 90 天覆盖一个完整工期，业主中途打开也不会失效。
            $ttl = 7776000;
            $shareToken = mp_issue_share($conf, $auth['cid'], $auth['oid'], $pid, $ttl);
            mp_json(['ok' => 1, 'share' => $shareToken, 'expires' => time() + $ttl]);

        case 'revoke_share':
            $auth = require_auth($conf, $body);
            $pid = isset($body['pid']) ? trim((string)$body['pid']) : '';
            if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                mp_json(['ok' => 0, 'msg' => 'pid invalid'], 400);
            }
            ensure_share_revocations($pdo);
            $stmt = $pdo->prepare(
                'INSERT INTO share_revocations (account_type, account, pid, revoked_at)
                 VALUES (\'openid\', :oid, :pid, :ts)
                 ON DUPLICATE KEY UPDATE revoked_at = VALUES(revoked_at)'
            );
            $stmt->execute([
                ':oid' => $auth['oid'],
                ':pid' => $pid,
                ':ts'  => (int)round(microtime(true) * 1000),
            ]);
            mp_json(['ok' => 1, 'revoked' => $pid]);

        case 'get_share':
            $shareToken = isset($body['share']) ? trim((string)$body['share']) : '';
            $share = mp_verify_share($conf, $shareToken);
            if (!$share) {
                mp_json(['ok' => 0, 'msg' => 'share expired'], 401);
            }
            $pid = (string)$share['pid'];
            if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                mp_json(['ok' => 0, 'msg' => 'share invalid'], 401);
            }
            ensure_share_revocations($pdo);
            $stmt = $pdo->prepare(
                'SELECT revoked_at FROM share_revocations
                 WHERE account_type = \'openid\' AND account = :oid AND pid = :pid LIMIT 1'
            );
            $stmt->execute([':oid' => $share['oid'], ':pid' => $pid]);
            $revokedAt = $stmt->fetchColumn();
            $iat = isset($share['iat']) ? (int)$share['iat'] : 0;
            if ($revokedAt !== false && $iat <= (int)$revokedAt) {
                mp_json(['ok' => 0, 'msg' => 'share revoked'], 401);
            }
            $stmt = $pdo->prepare(
                'SELECT data FROM projects
                 WHERE account_type = \'openid\' AND account = :oid AND pid = :pid LIMIT 1'
            );
            $stmt->execute([':oid' => $share['oid'], ':pid' => $pid]);
            $row = $stmt->fetch();
            if (!$row) {
                mp_json(['ok' => 0, 'msg' => '分享的项目已不存在'], 400);
            }
            $decoded = json_decode($row['data'], true);
            if (!is_array($decoded)) {
                mp_json(['ok' => 0, 'msg' => 'project unreadable'], 500);
            }
            mp_json(['ok' => 1, 'project' => owner_share_project($decoded, $pid)]);

        // 业主对分享方案表态：确认报价 / 提出疑问。
        // 免登录，凭分享令牌提交（令牌里已带 openid + pid，伪造不出来）。
        // 这是把「业主只能看」变成「能转化」的那一环：师傅据此知道该跟进谁。
        case 'submit_feedback':
            $shareToken = isset($body['share']) ? trim((string)$body['share']) : '';
            $share = mp_verify_share($conf, $shareToken);
            if (!$share) {
                mp_json(['ok' => 0, 'msg' => 'share expired'], 401);
            }
            $pid = (string)$share['pid'];
            if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                mp_json(['ok' => 0, 'msg' => 'share invalid'], 401);
            }
            ensure_share_revocations($pdo);
            $stmt = $pdo->prepare(
                'SELECT revoked_at FROM share_revocations
                 WHERE account_type = \'openid\' AND account = :oid AND pid = :pid LIMIT 1'
            );
            $stmt->execute([':oid' => $share['oid'], ':pid' => $pid]);
            $revokedAt = $stmt->fetchColumn();
            $iat = isset($share['iat']) ? (int)$share['iat'] : 0;
            if ($revokedAt !== false && $iat <= (int)$revokedAt) {
                mp_json(['ok' => 0, 'msg' => 'share revoked'], 401);
            }
            // 项目还在不在：删掉的项目不该继续收反馈
            $stmt = $pdo->prepare(
                'SELECT 1 FROM projects
                 WHERE account_type = \'openid\' AND account = :oid AND pid = :pid LIMIT 1'
            );
            $stmt->execute([':oid' => $share['oid'], ':pid' => $pid]);
            if (!$stmt->fetchColumn()) {
                mp_json(['ok' => 0, 'msg' => '分享的项目已不存在'], 400);
            }

            $kind = isset($body['kind']) ? trim((string)$body['kind']) : '';
            if ($kind !== 'confirm' && $kind !== 'question') {
                mp_json(['ok' => 0, 'msg' => 'kind invalid'], 400);
            }
            $text = isset($body['text']) ? trim((string)$body['text']) : '';
            if ($text !== '') {
                $text = function_exists('mb_substr')
                    ? mb_substr($text, 0, 200, 'UTF-8')
                    : substr($text, 0, 600);
            }
            // 疑问必须写清楚问什么，否则师傅收到一条空消息没法跟进
            if ($kind === 'question' && $text === '') {
                mp_json(['ok' => 0, 'msg' => '请简单写一下你的疑问'], 400);
            }

            ensure_share_feedback($pdo);
            $stmt = $pdo->prepare(
                'INSERT INTO share_feedback (openid, pid, kind, text, created_at)
                 VALUES (:oid, :pid, :kind, :text, :ts)'
            );
            $stmt->execute([
                ':oid'  => $share['oid'],
                ':pid'  => $pid,
                ':kind' => $kind,
                ':text' => $text,
                ':ts'   => time(),
            ]);
            mp_json(['ok' => 1, 'id' => (int)$pdo->lastInsertId()]);

        // 师傅查看业主反馈：给 pid 查单个项目，不给则查最近 100 条（跨项目未读用）
        case 'list_feedback':
            $auth = require_auth($conf, $body);
            $pid  = isset($body['pid']) ? trim((string)$body['pid']) : '';
            if ($pid !== '' && !preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                mp_json(['ok' => 0, 'msg' => 'pid invalid'], 400);
            }
            ensure_share_feedback($pdo);
            if ($pid === '') {
                $stmt = $pdo->prepare(
                    'SELECT id, pid, kind, text, created_at, read_at FROM share_feedback
                     WHERE openid = :oid ORDER BY id DESC LIMIT 100'
                );
                $stmt->execute([':oid' => $auth['oid']]);
            } else {
                $stmt = $pdo->prepare(
                    'SELECT id, pid, kind, text, created_at, read_at FROM share_feedback
                     WHERE openid = :oid AND pid = :pid ORDER BY id DESC LIMIT 50'
                );
                $stmt->execute([':oid' => $auth['oid'], ':pid' => $pid]);
            }
            $list = [];
            foreach ($stmt->fetchAll() as $r) {
                $list[] = [
                    'id'   => (int)$r['id'],
                    'pid'  => (string)$r['pid'],
                    'kind' => (string)$r['kind'],
                    'text' => (string)$r['text'],
                    'at'   => (int)$r['created_at'],
                    'read' => ((int)$r['read_at'] > 0) ? 1 : 0,
                ];
            }
            mp_json(['ok' => 1, 'list' => $list]);

        // 师傅标记已读：传 ids 精确标记，或传 pid 把该项目全部标记
        case 'read_feedback':
            $auth = require_auth($conf, $body);
            ensure_share_feedback($pdo);
            $ids = isset($body['ids']) && is_array($body['ids']) ? $body['ids'] : [];
            $clean = [];
            foreach ($ids as $v) {
                $n = (int)$v;
                if ($n > 0 && count($clean) < 100) {
                    $clean[] = $n;
                }
            }
            if ($clean) {
                $ph     = implode(',', array_fill(0, count($clean), '?'));
                $params = array_merge([time(), $auth['oid']], $clean);
                $stmt   = $pdo->prepare(
                    'UPDATE share_feedback SET read_at = ?
                     WHERE openid = ? AND read_at = 0 AND id IN (' . $ph . ')'
                );
                $stmt->execute($params);
                mp_json(['ok' => 1, 'updated' => $stmt->rowCount()]);
            }
            $pid = isset($body['pid']) ? trim((string)$body['pid']) : '';
            if ($pid === '' || !preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                mp_json(['ok' => 0, 'msg' => 'ids or pid required'], 400);
            }
            $stmt = $pdo->prepare(
                'UPDATE share_feedback SET read_at = :ts
                 WHERE openid = :oid AND pid = :pid AND read_at = 0'
            );
            $stmt->execute([':ts' => time(), ':oid' => $auth['oid'], ':pid' => $pid]);
            mp_json(['ok' => 1, 'updated' => $stmt->rowCount()]);

        case 'delete_project':
            $auth = require_auth($conf, $body);
            $pid = isset($body['pid']) ? trim((string)$body['pid']) : '';
            if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $pid)) {
                mp_json(['ok' => 0, 'msg' => 'pid invalid'], 400);
            }

            $stmt = $pdo->prepare('SELECT path FROM photos WHERE openid = :oid AND pid = :pid');
            $stmt->execute([':oid' => $auth['oid'], ':pid' => $pid]);
            $paths = $stmt->fetchAll(PDO::FETCH_COLUMN);

            // DDL 会隐式提交事务，建表必须在 beginTransaction 之前
            ensure_share_feedback($pdo);
            $pdo->beginTransaction();
            $pdo->prepare('DELETE FROM photos WHERE openid = :oid AND pid = :pid')
                ->execute([':oid' => $auth['oid'], ':pid' => $pid]);
            $pdo->prepare('DELETE FROM projects WHERE account_type = \'openid\' AND account = :oid AND pid = :pid')
                ->execute([':oid' => $auth['oid'], ':pid' => $pid]);
            // 项目没了，业主留下的反馈也要一起清掉（个保法的删除要彻底）
            $pdo->prepare('DELETE FROM share_feedback WHERE openid = :oid AND pid = :pid')
                ->execute([':oid' => $auth['oid'], ':pid' => $pid]);
            $pdo->commit();

            $files = 0;
            $root = realpath(__DIR__ . '/uploads');
            if ($root !== false) {
                foreach ($paths as $path) {
                    if (!is_string($path) || strpos($path, '/uploads/') !== 0) {
                        continue;
                    }
                    $full = realpath(__DIR__ . $path);
                    if ($full === false || !is_file($full)) {
                        continue;
                    }
                    if (strpos($full, $root . DIRECTORY_SEPARATOR) !== 0) {
                        continue;
                    }
                    if (@unlink($full)) {
                        $files++;
                    }
                }
            }
            mp_json(['ok' => 1, 'deleted' => $pid, 'files' => $files]);

        // 用户自助删除云端全部数据：个保法要求的便捷删除途径，
        // 原先只有「致电客服删除」一条路，不满足要求。
        case 'delete_account':
            $auth = require_auth($conf, $body);

            $cs = $pdo->prepare('SELECT COUNT(*) FROM projects WHERE account_type = \'openid\' AND account = :oid');
            $cs->execute([':oid' => $auth['oid']]);
            $projectCount = (int)$cs->fetchColumn();

            $stmt = $pdo->prepare('SELECT path FROM photos WHERE openid = :oid');
            $stmt->execute([':oid' => $auth['oid']]);
            $paths = $stmt->fetchAll(PDO::FETCH_COLUMN);

            // DDL 会隐式提交事务，建表必须在 beginTransaction 之前
            ensure_share_feedback($pdo);
            $pdo->beginTransaction();
            $pdo->prepare('DELETE FROM photos WHERE openid = :oid')
                ->execute([':oid' => $auth['oid']]);
            $pdo->prepare('DELETE FROM projects WHERE account_type = \'openid\' AND account = :oid')
                ->execute([':oid' => $auth['oid']]);
            $pdo->prepare('DELETE FROM share_feedback WHERE openid = :oid')
                ->execute([':oid' => $auth['oid']]);
            $pdo->commit();

            // 删磁盘文件，沿用 delete_project 的路径白名单校验，防止路径穿越
            $files = 0;
            $root = realpath(__DIR__ . '/uploads');
            if ($root !== false) {
                foreach ($paths as $path) {
                    if (!is_string($path) || strpos($path, '/uploads/') !== 0) {
                        continue;
                    }
                    $full = realpath(__DIR__ . $path);
                    if ($full === false || !is_file($full)) {
                        continue;
                    }
                    if (strpos($full, $root . DIRECTORY_SEPARATOR) !== 0) {
                        continue;
                    }
                    if (@unlink($full)) {
                        $files++;
                    }
                }
            }
            mp_json([
                'ok'       => 1,
                'projects' => $projectCount,
                'photos'   => count($paths),
                'files'    => $files,
            ]);

        // 读取报价配置：管理员拿到全量，普通用户只拿计算口径。按登录者所属公司隔离。
        case 'get_quote_config':
            $auth = require_auth($conf, $body);
            ensure_quote_config($pdo);
            $companyId = mp_company_of($pdo, $auth);
            $cfg = mp_quote_config($pdo, $companyId);
            $isAdmin = mp_is_company_admin($pdo, $conf, $auth);
            mp_json([
                'ok'     => 1,
                'admin'  => $isAdmin ? 1 : 0,
                'company' => $companyId,
                'config' => $isAdmin ? $cfg : mp_quote_config_public($cfg),
            ]);

        // 默认方案编辑器候选清单：admin 专用，按空间返回项目与单价及当前默认勾选
        case 'list_room_items':
            $auth = require_auth($conf, $body);
            if (!mp_is_company_admin($pdo, $conf, $auth)) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            ensure_quote_config($pdo);
            $companyId = mp_company_of($pdo, $auth);
            mp_json(['ok' => 1, 'rooms' => mp_room_items($pdo, mp_quote_config($pdo, $companyId), $companyId)]);

        // 公司单项价清单：admin 专用，返回全局价与本公司覆盖价
        case 'list_item_prices':
            $auth = require_auth($conf, $body);
            if (!mp_is_company_admin($pdo, $conf, $auth)) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $companyId = mp_company_of($pdo, $auth);
            ensure_company_item_price($pdo);
            $stmt = $pdo->prepare(
                'SELECT i.id, i.name, i.factor_type, i.description, i.price AS base_price,
                        c.name AS cat_name, cip.price AS company_price
                 FROM items i
                 LEFT JOIN categories c ON c.id = i.category_id
                 LEFT JOIN company_item_price cip ON cip.item_id = i.id AND cip.company_id = ?
                 ORDER BY i.category_id, i.name'
            );
            $stmt->execute([$companyId]);
            $items = [];
            foreach ($stmt->fetchAll() as $r) {
                $base = floatval($r['base_price']);
                $custom = $r['company_price'] !== null;
                $items[] = [
                    'id'     => (int)$r['id'],
                    'name'   => (string)$r['name'],
                    'cat'    => (string)$r['cat_name'],
                    'unit'   => (string)$r['factor_type'],
                    'desc'   => (string)$r['description'],
                    'base'   => $base,
                    'price'  => $custom ? floatval($r['company_price']) : $base,
                    'custom' => $custom ? 1 : 0,
                ];
            }
            mp_json(['ok' => 1, 'company' => $companyId, 'items' => $items]);

        // 设置/清除公司单项价：price 传 null 或空串表示恢复全局价
        case 'set_item_price':
            $auth = require_auth($conf, $body);
            if (!mp_is_company_admin($pdo, $conf, $auth)) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $companyId = mp_company_of($pdo, $auth);
            $itemId = isset($body['item_id']) ? intval($body['item_id']) : 0;
            if ($itemId <= 0) {
                mp_json(['ok' => 0, 'msg' => 'item_id required'], 400);
            }
            ensure_company_item_price($pdo);
            $exists = $pdo->prepare('SELECT name FROM items WHERE id = ? LIMIT 1');
            $exists->execute([$itemId]);
            $itemName = $exists->fetchColumn();
            if ($itemName === false) {
                mp_json(['ok' => 0, 'msg' => 'unknown item'], 400);
            }
            $price = array_key_exists('price', $body) ? $body['price'] : null;
            $clear = ($price === null || $price === '');
            if ($clear) {
                $stmt = $pdo->prepare('DELETE FROM company_item_price WHERE company_id = ? AND item_id = ?');
                $stmt->execute([$companyId, $itemId]);
            } else {
                if (!is_numeric($price) || floatval($price) < 0 || floatval($price) > 100000) {
                    mp_json(['ok' => 0, 'msg' => 'price must be 0~100000'], 400);
                }
                $stmt = $pdo->prepare(
                    'INSERT INTO company_item_price (company_id, item_id, price)
                     VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE price = VALUES(price)'
                );
                $stmt->execute([$companyId, $itemId, round(floatval($price), 2)]);
            }
            mp_price_cache_clear($companyId);
            mp_json([
                'ok'      => 1,
                'company' => $companyId,
                'item_id' => $itemId,
                'name'    => (string)$itemName,
                'custom'  => $clear ? 0 : 1,
            ]);

        // 更新报价配置：本公司管理员可写，且只允许调系数与壁布单价
        case 'set_quote_config':
            $auth = require_auth($conf, $body);
            if (!mp_is_company_admin($pdo, $conf, $auth)) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $companyId = mp_company_of($pdo, $auth);
            $key = isset($body['key']) ? trim((string)$body['key']) : '';
            $allowed = ['grade_factor', 'full_ratio', 'old_surcharge', 'mgmt_fee', 'room_factor', 'default_keep', 'wallcloth_price'];
            if (!in_array($key, $allowed, true)) {
                mp_json(['ok' => 0, 'msg' => 'key not allowed'], 400);
            }
            $value = isset($body['value']) ? $body['value'] : null;
            if ($value === null) {
                mp_json(['ok' => 0, 'msg' => 'value required'], 400);
            }
            if (is_string($value)) {
                $data = json_decode($value, true);
                if ($data === null) {
                    mp_json(['ok' => 0, 'msg' => 'value must be json'], 400);
                }
                $json = $value;
            } else {
                $data = $value;
                $json = json_encode($value, JSON_UNESCAPED_UNICODE);
            }
            if (strlen($json) > 65536) {
                mp_json(['ok' => 0, 'msg' => 'value too large'], 413);
            }
            $bad = '';
            if ($key === 'grade_factor') {
                if (!is_array($data)) {
                    $bad = 'grade_factor must be object';
                } else {
                    foreach (['eco', 'mid', 'lux'] as $g) {
                        if (!isset($data[$g]) || !is_numeric($data[$g]) || $data[$g] < 0.5 || $data[$g] > 2) {
                            $bad = 'grade_factor.' . $g . ' must be 0.5~2';
                            break;
                        }
                    }
                }
            } elseif ($key === 'room_factor') {
                if (!is_array($data)) {
                    $bad = 'room_factor must be object';
                } else {
                    $sum = 0;
                    foreach ($data as $v) {
                        if (!is_numeric($v) || $v <= 0 || $v > 1) {
                            $bad = 'room_factor value must be 0~1';
                            break;
                        }
                        $sum += floatval($v);
                    }
                    if ($bad === '' && ($sum < 0.5 || $sum > 2)) {
                        $bad = 'room_factor sum out of range';
                    }
                }
            } elseif ($key === 'default_keep') {
                if (!is_array($data)) {
                    $bad = 'default_keep must be object';
                } else {
                    // 项目名必须真实存在且确实挂在该空间下；写错名字会让报价静默少算，这里直接拒绝
                    $roomIds = [];
                    foreach ($pdo->query('SELECT id, name FROM room_types') as $row) {
                        $roomIds[(string)$row['name']] = (int)$row['id'];
                    }
                    $itemIds = [];
                    foreach ($pdo->query('SELECT id, name FROM items') as $row) {
                        $itemIds[(string)$row['name']] = (int)$row['id'];
                    }
                    $mounts = [];
                    foreach ($pdo->query('SELECT roomtype_id, item_id FROM roomtype_category_item') as $row) {
                        $mounts[(int)$row['roomtype_id']][(int)$row['item_id']] = true;
                    }
                    $main = mp_main_material(mp_quote_config($pdo, $companyId));
                    $total = 0;
                    foreach ($data as $roomName => $names) {
                        $roomName = (string)$roomName;
                        if (!isset($roomIds[$roomName])) {
                            $bad = 'unknown room: ' . $roomName;
                            break;
                        }
                        if (!is_array($names) || array_values($names) !== $names) {
                            $bad = $roomName . ' must be array';
                            break;
                        }
                        if (count($names) > 80) {
                            $bad = $roomName . ' has too many items';
                            break;
                        }
                        foreach ($names as $n) {
                            $n = (string)$n;
                            if (!isset($itemIds[$n])) {
                                $bad = 'unknown item: ' . $n;
                                break 2;
                            }
                            if (in_array($n, $main, true)) {
                                $bad = $n . ' 由全包系数统一计提，不能加入默认方案';
                                break 2;
                            }
                            if (empty($mounts[$roomIds[$roomName]][$itemIds[$n]])) {
                                $bad = $n . ' 未挂到' . $roomName;
                                break 2;
                            }
                        }
                        $total += count($names);
                    }
                    if ($bad === '' && $total > 400) {
                        $bad = 'too many items';
                    }
                }
            } else {
                // 壁布单价 0 表示不自动计价（仍按选样另计），上限与 calc_quote 的截断一致
                $ranges = ['full_ratio' => [1, 3], 'old_surcharge' => [1, 2], 'mgmt_fee' => [1, 1.5], 'wallcloth_price' => [0, 1000]];
                $lo = $ranges[$key][0];
                $hi = $ranges[$key][1];
                if (!is_numeric($data) || $data < $lo || $data > $hi) {
                    $bad = $key . ' must be ' . $lo . '~' . $hi;
                }
            }
            if ($bad !== '') {
                mp_json(['ok' => 0, 'msg' => $bad], 400);
            }
            ensure_quote_config($pdo);
            $stmt = $pdo->prepare(
                'INSERT INTO quote_config (company_id, config_key, config_value)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)'
            );
            $stmt->execute([$companyId, $key, $json]);
            mp_json(['ok' => 1, 'key' => $key, 'company' => $companyId]);

        // ---- 公司配置与成员管理 ----
        // 公司配置：六类只影响展示与录入默认值，计价系数仍走 quote_config。
        case 'get_company_settings':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            $company = mp_company_id($me['company_id']);
            ensure_company_settings($pdo);
            $stmt = $pdo->prepare(
                'SELECT config_key, config_value FROM company_settings WHERE company_id = ?'
            );
            $stmt->execute([$company]);
            $settings = [];
            foreach ($stmt->fetchAll() as $row) {
                $decoded = json_decode($row['config_value'], true);
                $settings[$row['config_key']] = $decoded !== null ? $decoded : $row['config_value'];
            }
            $cnt = $pdo->prepare('SELECT COUNT(*) FROM company_members WHERE company_id = ?');
            $cnt->execute([$company]);
            mp_json([
                'ok'       => 1,
                'company'  => $company,
                'is_admin' => intval($me['is_admin']) === 1 ? 1 : 0,
                'name'     => (string)$me['display_name'],
                'member_uid' => (string)$me['member_uid'],
                'team'     => intval($cnt->fetchColumn()),
                'settings' => $settings,
            ]);

        // 保存公司配置：仅本公司管理员；key 白名单 + 单值 64KB 上限。
        case 'save_company_settings':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            if (intval($me['is_admin']) !== 1) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $key = isset($body['key']) ? trim((string)$body['key']) : '';
            $allowed = ['profile', 'ui', 'tpl', 'local_plan', 'water_start', 'mat_price'];
            if (!in_array($key, $allowed, true)) {
                mp_json(['ok' => 0, 'msg' => 'unknown key'], 400);
            }
            $value = array_key_exists('value', $body) ? $body['value'] : null;
            if (!is_array($value)) {
                mp_json(['ok' => 0, 'msg' => 'value must be object'], 400);
            }
            if ($key === 'profile') {
                $value = mp_sanitize_company_profile($value);
                if ($value === null) {
                    mp_json(['ok' => 0, 'msg' => 'profile invalid'], 400);
                }
            }
            $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($json === false) {
                mp_json(['ok' => 0, 'msg' => 'value not serializable'], 400);
            }
            if (strlen($json) > 65536) {
                mp_json(['ok' => 0, 'msg' => 'value too large'], 413);
            }
            ensure_company_settings($pdo);
            $company = mp_company_id($me['company_id']);
            $stmt = $pdo->prepare(
                'INSERT INTO company_settings (company_id, config_key, config_value)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)'
            );
            $stmt->execute([$company, $key, $json]);
            mp_json(['ok' => 1, 'key' => $key, 'company' => $company, 'updated_at' => date('c')]);

        // 成员列表：所有成员可看；邀请码只回给管理员。
        case 'get_company_team':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            $company = mp_company_id($me['company_id']);
            $stmt = $pdo->prepare(
                'SELECT member_uid, display_name, is_admin, joined_at
                 FROM company_members WHERE company_id = ?
                 ORDER BY is_admin DESC, joined_at ASC, openid ASC'
            );
            $stmt->execute([$company]);
            $members = [];
            foreach ($stmt->fetchAll() as $row) {
                $members[] = [
                    'uid'    => (string)$row['member_uid'],
                    'name'   => (string)$row['display_name'],
                    'admin'  => intval($row['is_admin']) === 1 ? 1 : 0,
                    'joined' => (string)$row['joined_at'],
                    'me'     => ((string)$row['member_uid'] === (string)$me['member_uid']) ? 1 : 0,
                ];
            }
            $profile = mp_company_profile($pdo, $company);
            $out = [
                'ok'       => 1,
                'company'  => $company,
                'is_admin' => intval($me['is_admin']) === 1 ? 1 : 0,
                'name'     => (string)$me['display_name'],
                'members'  => $members,
                'brand'    => isset($profile['brand']) ? (string)$profile['brand'] : '',
                'company_name' => isset($profile['company']) ? (string)$profile['company'] : '',
                'invites'  => [],
            ];
            if (intval($me['is_admin']) === 1) {
                ensure_company_invites($pdo);
                $iv = $pdo->prepare(
                    'SELECT code, invite_admin, uses, max_uses, expires_at
                     FROM company_invites
                     WHERE company_id = ? AND revoked = 0 AND expires_at > NOW()
                     ORDER BY created_at DESC LIMIT 5'
                );
                $iv->execute([$company]);
                foreach ($iv->fetchAll() as $row) {
                    $out['invites'][] = [
                        'code'    => (string)$row['code'],
                        'admin'   => intval($row['invite_admin']) === 1 ? 1 : 0,
                        'uses'    => intval($row['uses']),
                        'max'     => intval($row['max_uses']),
                        'expires' => (string)$row['expires_at'],
                    ];
                }
            }
            mp_json($out);

        // 生成邀请码：同公司只保留最新一张，旧的立即作废。
        case 'create_company_invite':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            if (intval($me['is_admin']) !== 1) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $company = mp_company_id($me['company_id']);
            $name = mp_clean_member_name(isset($body['name']) ? $body['name'] : '');
            if ($name !== '' && (string)$me['display_name'] === '') {
                $up = $pdo->prepare('UPDATE company_members SET display_name = ? WHERE openid = ?');
                $up->execute([$name, $auth['oid']]);
            }
            $inviteAdmin = !empty($body['admin']) ? 1 : 0;
            $expires = date('Y-m-d H:i:s', time() + 7 * 86400);
            ensure_company_invites($pdo);
            $pdo->beginTransaction();
            try {
                $pdo->prepare('UPDATE company_invites SET revoked = 1 WHERE company_id = ? AND revoked = 0')
                    ->execute([$company]);
                $code = '';
                for ($i = 0; $i < 6; $i++) {
                    $candidate = mp_invite_code();
                    try {
                        $ins = $pdo->prepare(
                            'INSERT INTO company_invites
                             (code, company_id, inviter_openid, invite_admin, max_uses, uses, revoked, expires_at)
                             VALUES (?, ?, ?, ?, 50, 0, 0, ?)'
                        );
                        $ins->execute([$candidate, $company, $auth['oid'], $inviteAdmin, $expires]);
                        $code = $candidate;
                        break;
                    } catch (PDOException $e) {
                        if ((string)$e->getCode() !== '23000') {
                            throw $e;
                        }
                    }
                }
                if ($code === '') {
                    throw new RuntimeException('invite code collision');
                }
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                mp_json(['ok' => 0, 'msg' => 'invite create failed'], 500);
            }
            mp_json([
                'ok'      => 1,
                'code'    => $code,
                'expires' => $expires,
                'days'    => 7,
                'admin'   => $inviteAdmin,
            ]);

        case 'revoke_company_invite':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            if (intval($me['is_admin']) !== 1) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $code = strtoupper(trim((string)(isset($body['code']) ? $body['code'] : '')));
            if (!preg_match('/^[A-Z2-9]{8}$/', $code)) {
                mp_json(['ok' => 0, 'msg' => 'code invalid'], 400);
            }
            ensure_company_invites($pdo);
            $stmt = $pdo->prepare(
                'UPDATE company_invites SET revoked = 1 WHERE code = ? AND company_id = ?'
            );
            $stmt->execute([$code, mp_company_id($me['company_id'])]);
            mp_json(['ok' => 1, 'revoked' => $stmt->rowCount() > 0 ? 1 : 0]);

        // 加入前预览：只回公司名与邀请人，不回 company_id 与成员列表。
        case 'get_invite_info':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            $code = strtoupper(trim((string)(isset($body['code']) ? $body['code'] : '')));
            if (!preg_match('/^[A-Z2-9]{8}$/', $code)) {
                mp_json(['ok' => 0, 'msg' => '邀请码格式不对'], 400);
            }
            ensure_company_invites($pdo);
            $stmt = $pdo->prepare(
                'SELECT company_id, inviter_openid, invite_admin, uses, max_uses, expires_at
                 FROM company_invites
                 WHERE code = ? AND revoked = 0 AND expires_at > NOW() AND uses < max_uses LIMIT 1'
            );
            $stmt->execute([$code]);
            $inv = $stmt->fetch();
            if ($inv === false) {
                mp_json(['ok' => 0, 'msg' => '邀请码已失效'], 400);
            }
            $profile = mp_company_profile($pdo, $inv['company_id']);
            $inviter = mp_member_row($pdo, $inv['inviter_openid']);
            mp_json([
                'ok'       => 1,
                'brand'    => isset($profile['brand']) ? (string)$profile['brand'] : '',
                'company_name' => isset($profile['company']) ? (string)$profile['company'] : '',
                'inviter'  => $inviter ? (string)$inviter['display_name'] : '',
                'admin'    => intval($inv['invite_admin']) === 1 ? 1 : 0,
                'expires'  => (string)$inv['expires_at'],
                'joined'   => (mp_company_id($inv['company_id']) === mp_company_id($me['company_id'])) ? 1 : 0,
            ]);

        // 接受邀请：个人公司可直接并入团队；已在其他团队需先退出。
        case 'join_company':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            $code = strtoupper(trim((string)(isset($body['code']) ? $body['code'] : '')));
            if (!preg_match('/^[A-Z2-9]{8}$/', $code)) {
                mp_json(['ok' => 0, 'msg' => '邀请码格式不对'], 400);
            }
            ensure_company_invites($pdo);
            $cur = mp_company_id($me['company_id']);
            $pdo->beginTransaction();
            try {
                $sel = $pdo->prepare(
                    'SELECT company_id, invite_admin FROM company_invites
                     WHERE code = ? AND revoked = 0 AND expires_at > NOW() AND uses < max_uses
                     LIMIT 1 FOR UPDATE'
                );
                $sel->execute([$code]);
                $inv = $sel->fetch();
                if ($inv === false) {
                    $pdo->rollBack();
                    mp_json(['ok' => 0, 'msg' => '邀请码已失效'], 400);
                }
                $target = mp_company_id($inv['company_id']);
                if ($target === $cur) {
                    $pdo->commit();
                    mp_json(['ok' => 1, 'already' => 1, 'company' => $target, 'is_admin' => intval($me['is_admin'])]);
                }
                // 只有在个人空间（s 前缀且仅自己一人）才能直接并入团队；
                // 已有团队的成员必须先退出，避免把整个团队一起带走。
                $solo = false;
                if (strpos($cur, 's') === 0) {
                    $cnt = $pdo->prepare('SELECT COUNT(*) FROM company_members WHERE company_id = ?');
                    $cnt->execute([$cur]);
                    $solo = intval($cnt->fetchColumn()) <= 1;
                }
                if (!$solo) {
                    $pdo->rollBack();
                    mp_json(['ok' => 0, 'msg' => '请先退出当前公司再加入'], 409);
                }
                $up = $pdo->prepare(
                    'UPDATE company_invites SET uses = uses + 1
                     WHERE code = ? AND revoked = 0 AND expires_at > NOW() AND uses < max_uses'
                );
                $up->execute([$code]);
                if ($up->rowCount() < 1) {
                    $pdo->rollBack();
                    mp_json(['ok' => 0, 'msg' => '邀请码已失效'], 409);
                }
                $adm = intval($inv['invite_admin']) === 1 ? 1 : 0;
                $mup = $pdo->prepare(
                    'UPDATE company_members SET company_id = ?, is_admin = ?, joined_at = NOW() WHERE openid = ?'
                );
                $mup->execute([$target, $adm, $auth['oid']]);
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                mp_json(['ok' => 0, 'msg' => '加入失败'], 500);
            }
            mp_json(['ok' => 1, 'company' => $target, 'is_admin' => $adm]);

        case 'leave_company':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            $company = mp_company_id($me['company_id']);
            if ($company === 'default') {
                mp_json(['ok' => 0, 'msg' => '系统默认公司不能退出'], 409);
            }
            $total = $pdo->prepare('SELECT COUNT(*) FROM company_members WHERE company_id = ?');
            $total->execute([$company]);
            if (intval($total->fetchColumn()) <= 1) {
                mp_json(['ok' => 0, 'msg' => '当前是个人空间，无需退出'], 400);
            }
            if (intval($me['is_admin']) === 1) {
                $cnt = $pdo->prepare(
                    'SELECT COUNT(*) FROM company_members WHERE company_id = ? AND is_admin = 1 AND openid <> ?'
                );
                $cnt->execute([$company, $auth['oid']]);
                if (intval($cnt->fetchColumn()) === 0) {
                    mp_json(['ok' => 0, 'msg' => '请先把其他成员设为管理员'], 409);
                }
            }
            mp_move_to_solo($pdo, $auth['oid']);
            mp_json(['ok' => 1, 'company' => mp_solo_company_id($auth['oid'])]);

        case 'set_member_admin':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            if (intval($me['is_admin']) !== 1) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $company = mp_company_id($me['company_id']);
            $uid = trim((string)(isset($body['uid']) ? $body['uid'] : ''));
            $next = !empty($body['admin']) ? 1 : 0;
            $sel = $pdo->prepare(
                'SELECT openid, is_admin FROM company_members WHERE member_uid = ? AND company_id = ? LIMIT 1'
            );
            $sel->execute([$uid, $company]);
            $target = $sel->fetch();
            if ($target === false) {
                mp_json(['ok' => 0, 'msg' => '成员不存在'], 400);
            }
            if (intval($target['is_admin']) === 1 && $next === 0) {
                $cnt = $pdo->prepare(
                    'SELECT COUNT(*) FROM company_members WHERE company_id = ? AND is_admin = 1 AND openid <> ?'
                );
                $cnt->execute([$company, $target['openid']]);
                if (intval($cnt->fetchColumn()) === 0) {
                    mp_json(['ok' => 0, 'msg' => '至少保留一名管理员'], 409);
                }
            }
            $up = $pdo->prepare('UPDATE company_members SET is_admin = ? WHERE openid = ?');
            $up->execute([$next, $target['openid']]);
            mp_json(['ok' => 1, 'uid' => $uid, 'admin' => $next]);

        case 'remove_member':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            if (intval($me['is_admin']) !== 1) {
                mp_json(['ok' => 0, 'msg' => 'forbidden'], 403);
            }
            $company = mp_company_id($me['company_id']);
            $uid = trim((string)(isset($body['uid']) ? $body['uid'] : ''));
            if ($uid === (string)$me['member_uid']) {
                mp_json(['ok' => 0, 'msg' => '不能移出自己'], 400);
            }
            $sel = $pdo->prepare(
                'SELECT openid FROM company_members WHERE member_uid = ? AND company_id = ? LIMIT 1'
            );
            $sel->execute([$uid, $company]);
            $targetOpenid = $sel->fetchColumn();
            if ($targetOpenid === false) {
                mp_json(['ok' => 0, 'msg' => '成员不存在'], 400);
            }
            mp_move_to_solo($pdo, $targetOpenid);
            mp_json(['ok' => 1, 'uid' => $uid]);

        case 'update_my_name':
            $auth = require_auth($conf, $body);
            $me = mp_ensure_membership($pdo, $conf, $auth);
            $name = mp_clean_member_name(isset($body['name']) ? $body['name'] : '');
            if ($name === '') {
                mp_json(['ok' => 0, 'msg' => '昵称不能为空'], 400);
            }
            $stmt = $pdo->prepare('UPDATE company_members SET display_name = ? WHERE openid = ?');
            $stmt->execute([$name, $auth['oid']]);
            mp_json(['ok' => 1, 'name' => $name]);

        case 'calc_quote':
            // 1.2.5 起按房间尺寸精算（calc_ver=2）；老客户端不传，继续走旧口径。
            // 登录令牌可选：带了就按所属公司取配置，没带仍走 default 公司。
            $auth = mp_verify_token($conf, mp_request_token($body));
            $companyId = mp_company_of($pdo, is_array($auth) ? $auth : []);
            $ver = isset($body['calc_ver']) ? intval($body['calc_ver']) : 1;
            if ($ver >= 2) {
                mp_calc_quote_rooms($pdo, $body, $companyId);
            }
            mp_calc_quote_v2($pdo, $body, $companyId);

        default:
            mp_json(['ok' => 0, 'msg' => 'unknown action'], 400);
    }

} catch (Throwable $e) {
    error_log('mp api error: ' . $e->getMessage());
    mp_json(['ok' => 0, 'msg' => 'server error'], 500);
}

function mp_qty_new($name, $factorType, $roomArea)
{
    switch ($factorType) {
        case '周长':
            return round(sqrt($roomArea) * 4, 1);
        case '单项':
            return 1;
        case '墙面':
            return round($roomArea * 2.5, 1);   // 墙面展开
        case '顶地':
            if (strpos($name, '吊') !== false && strpos($name, '拆除') === false) {
                return round($roomArea, 1);      // 吊顶=面积
            }
            if (strpos($name, '防水') !== false) {
                return round($roomArea * 2.5, 1); // 墙面防水=展开
            }
            return round($roomArea, 1);           // 地面=面积
        default:
            return 1;
    }
}

// 报价配置表：把硬编码的系数/方案项移到数据库，调价不用改代码重新部署。
// 表自动建；配置缺失时回退到代码里的默认值，不会崩。
function ensure_quote_config(PDO $pdo)
{
    static $done = false;
    if ($done) return;
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS quote_config (
           company_id VARCHAR(32) NOT NULL DEFAULT \'default\',
           config_key VARCHAR(64) NOT NULL,
           config_value TEXT NOT NULL,
           updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           PRIMARY KEY (company_id, config_key)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
    $done = true;
}

// 公司成员表：openid -> 公司。客户端不能自报公司，只能通过邀请码加入。
// member_uid 是给客户端看的公开标识，避免把 openid 暴露给同公司其他成员。
function ensure_company_members(PDO $pdo)
{
    static $done = false;
    if ($done) return;
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS company_members (
           openid VARCHAR(64) NOT NULL PRIMARY KEY,
           member_uid VARCHAR(24) NOT NULL DEFAULT \'\',
           display_name VARCHAR(32) NOT NULL DEFAULT \'\',
           company_id VARCHAR(32) NOT NULL DEFAULT \'default\',
           is_admin TINYINT(1) NOT NULL DEFAULT 0,
           joined_at DATETIME NULL DEFAULT NULL,
           updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           UNIQUE KEY uk_member_uid (member_uid),
           KEY idx_company (company_id)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
    // 老部署升级：逐列补齐，避免 ALTER 在不支持的 MySQL 版本上直接报错。
    if (!mp_column_exists($pdo, 'company_members', 'member_uid')) {
        $pdo->exec('ALTER TABLE company_members ADD COLUMN member_uid VARCHAR(24) NOT NULL DEFAULT \'\' AFTER openid');
    }
    if (!mp_column_exists($pdo, 'company_members', 'display_name')) {
        $pdo->exec('ALTER TABLE company_members ADD COLUMN display_name VARCHAR(32) NOT NULL DEFAULT \'\' AFTER member_uid');
    }
    if (!mp_column_exists($pdo, 'company_members', 'joined_at')) {
        $pdo->exec('ALTER TABLE company_members ADD COLUMN joined_at DATETIME NULL DEFAULT NULL AFTER is_admin');
    }
    // 已存在的成员补公开 uid 与加入时间；uid 与 login 返回的算法保持一致。
    $pdo->exec("UPDATE company_members SET member_uid = SUBSTRING(SHA2(CONCAT('mp-uid|', openid), 256), 1, 16) WHERE member_uid = ''");
    $pdo->exec('UPDATE company_members SET joined_at = updated_at WHERE joined_at IS NULL');
    if (!mp_index_exists($pdo, 'company_members', 'uk_member_uid')) {
        $pdo->exec('ALTER TABLE company_members ADD UNIQUE KEY uk_member_uid (member_uid)');
    }
    $done = true;
}

function mp_column_exists(PDO $pdo, $table, $column)
{
    $stmt = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?'
    );
    $stmt->execute([$table, $column]);
    return intval($stmt->fetchColumn()) > 0;
}

function mp_index_exists(PDO $pdo, $table, $index)
{
    $stmt = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?'
    );
    $stmt->execute([$table, $index]);
    return intval($stmt->fetchColumn()) > 0;
}

// 公司级配置：公司信息、界面入口、报价单模板、局部翻新/水电/主材单价。
// 与 quote_config 分开存：这些是展示与录入默认值，quote_config 是计价系数。
function ensure_company_settings(PDO $pdo)
{
    static $done = false;
    if ($done) return;
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS company_settings (
           company_id VARCHAR(32) NOT NULL DEFAULT \'default\',
           config_key VARCHAR(32) NOT NULL,
           config_value MEDIUMTEXT NOT NULL,
           updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           PRIMARY KEY (company_id, config_key)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
    $done = true;
}

// 邀请码：8 位、7 天有效、可多次使用，同一公司只保留最新一张。
function ensure_company_invites(PDO $pdo)
{
    static $done = false;
    if ($done) return;
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS company_invites (
           code CHAR(8) NOT NULL PRIMARY KEY,
           company_id VARCHAR(32) NOT NULL DEFAULT \'default\',
           inviter_openid VARCHAR(64) NOT NULL DEFAULT \'\',
           invite_admin TINYINT(1) NOT NULL DEFAULT 0,
           max_uses INT NOT NULL DEFAULT 50,
           uses INT NOT NULL DEFAULT 0,
           revoked TINYINT(1) NOT NULL DEFAULT 0,
           expires_at DATETIME NOT NULL,
           created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
           KEY idx_company (company_id, revoked)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
    $done = true;
}

// 公司单项价：只覆盖 items.price 的单价，项目本身与空间挂载仍走全局价目表。
// 没有记录的行（含 default 公司）继续用全局价，升级前后口径一致。
function ensure_company_item_price(PDO $pdo)
{
    static $done = false;
    if ($done) return;
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS company_item_price (
           company_id VARCHAR(32) NOT NULL DEFAULT \'default\',
           item_id INT NOT NULL,
           price DECIMAL(10,2) NOT NULL,
           updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           PRIMARY KEY (company_id, item_id)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
    $done = true;
}

// 公司标识只允许小写字母/数字/下划线/短横线；非法值一律落回 default。
function mp_company_id($v)
{
    $s = strtolower(trim((string)$v));
    if (!preg_match('/^[a-z0-9_-]{1,32}$/', $s)) {
        return 'default';
    }
    return $s;
}

// 当前登录者所属公司。未登录或未挂接的账号落到 default，保持升级前口径。
function mp_company_of(PDO $pdo, array $auth)
{
    static $cache = [];
    $oid = isset($auth['oid']) ? (string)$auth['oid'] : '';
    if ($oid === '') {
        return 'default';
    }
    if (array_key_exists($oid, $cache)) {
        return $cache[$oid];
    }
    ensure_company_members($pdo);
    $stmt = $pdo->prepare('SELECT company_id FROM company_members WHERE openid = ? LIMIT 1');
    $stmt->execute([$oid]);
    $row = $stmt->fetchColumn();
    $cache[$oid] = ($row === false) ? 'default' : mp_company_id($row);
    return $cache[$oid];
}

// 公开成员标识：与 login 返回的 uid 同算法，客户端只拿得到这个，不接触 openid。
function mp_member_uid($openid)
{
    return substr(hash('sha256', 'mp-uid|' . (string)$openid), 0, 16);
}

// 个人公司：没有加入任何团队的用户各自落在独立空间，互不可见。
// 前缀 s 便于和人工配置的公司 id 区分，也满足 mp_company_id 的字符限制。
function mp_solo_company_id($openid)
{
    return 's' . substr(hash('sha256', 'mp-company|' . (string)$openid), 0, 12);
}

function mp_is_global_admin(array $conf, $openid)
{
    if (!isset($conf['admin_openids']) || !is_array($conf['admin_openids'])) {
        return false;
    }
    $oid = (string)$openid;
    if ($oid === '') {
        return false;
    }
    foreach ($conf['admin_openids'] as $v) {
        if ((string)$v === $oid) {
            return true;
        }
    }
    return false;
}

function mp_member_row(PDO $pdo, $openid)
{
    ensure_company_members($pdo);
    $stmt = $pdo->prepare(
        'SELECT openid, member_uid, display_name, company_id, is_admin, joined_at
         FROM company_members WHERE openid = ? LIMIT 1'
    );
    $stmt->execute([(string)$openid]);
    $row = $stmt->fetch();
    return $row === false ? null : $row;
}

// 首次进入公司页时建档：白名单管理员留在 default，普通用户落在自己的个人公司。
// 个人公司只有自己，所以默认就是管理员，可以改公司信息并邀请同事。
function mp_ensure_membership(PDO $pdo, array $conf, array $auth)
{
    $openid = isset($auth['oid']) ? (string)$auth['oid'] : '';
    if ($openid === '') {
        return null;
    }
    $row = mp_member_row($pdo, $openid);
    if ($row) {
        return $row;
    }
    $company = mp_is_global_admin($conf, $openid) ? 'default' : mp_solo_company_id($openid);
    $stmt = $pdo->prepare(
        'INSERT INTO company_members (openid, member_uid, display_name, company_id, is_admin, joined_at)
         VALUES (?, ?, \'\', ?, 1, NOW())
         ON DUPLICATE KEY UPDATE member_uid = VALUES(member_uid)'
    );
    $stmt->execute([$openid, mp_member_uid($openid), $company]);
    return mp_member_row($pdo, $openid);
}

// 移出团队时回到自己的个人公司，不落到 default，避免继续看到原公司配置。
function mp_move_to_solo(PDO $pdo, $openid)
{
    ensure_company_members($pdo);
    $company = mp_solo_company_id($openid);
    $stmt = $pdo->prepare('UPDATE company_members SET company_id = ?, is_admin = 1 WHERE openid = ?');
    $stmt->execute([$company, (string)$openid]);
    return $company;
}

function mp_clean_member_name($v)
{
    $s = trim((string)$v);
    $s = preg_replace('/[\x00-\x1F\x7F]/u', '', $s);
    if (function_exists('mb_substr')) {
        $s = mb_substr($s, 0, 16, 'UTF-8');
    } else {
        $s = substr($s, 0, 48);
    }
    return $s;
}

function mp_clean_text($v, $max)
{
    $s = trim((string)$v);
    $s = preg_replace('/[\x00-\x1F\x7F]/u', '', $s);
    if (function_exists('mb_substr')) {
        $s = mb_substr($s, 0, $max, 'UTF-8');
    } else {
        $s = substr($s, 0, $max * 3);
    }
    return $s;
}

// 公司资料只收展示字段；电话仍由客户端校验，这里只限长度，避免同步出超长字符串。
function mp_sanitize_company_profile($p)
{
    if (!is_array($p)) {
        return null;
    }
    $out = [];
    $limits = ['brand' => 30, 'company' => 40, 'phone' => 20, 'city' => 20, 'slogan' => 40, 'brands' => 120];
    foreach ($limits as $k => $max) {
        if (isset($p[$k]) && is_scalar($p[$k])) {
            $out[$k] = mp_clean_text($p[$k], $max);
        }
    }
    if (isset($p['stats']) && is_array($p['stats'])) {
        $stats = [];
        foreach (['years', 'projects', 'addons'] as $k) {
            if (isset($p['stats'][$k]) && is_scalar($p['stats'][$k])) {
                $stats[$k] = mp_clean_text($p['stats'][$k], 12);
            }
        }
        $out['stats'] = $stats;
    }
    if (isset($p['watermark']) && is_array($p['watermark'])) {
        $wm = ['set' => !empty($p['watermark']['set'])];
        $wmText = ['name' => 30, 'phone' => 20, 'wechat' => 20, 'addr' => 30];
        foreach ($wmText as $k => $max) {
            if (isset($p['watermark'][$k]) && is_scalar($p['watermark'][$k])) {
                $wm[$k] = mp_clean_text($p['watermark'][$k], $max);
            }
        }
        $wm['showTime'] = isset($p['watermark']['showTime'])
            ? !empty($p['watermark']['showTime'])
            : (!isset($p['watermark']['showDate']) || !empty($p['watermark']['showDate']));
        $wm['showDate'] = $wm['showTime'];
        $wm['showPlace'] = !isset($p['watermark']['showPlace']) || !empty($p['watermark']['showPlace']);
        $wm['showContact'] = !isset($p['watermark']['showContact']) || !empty($p['watermark']['showContact']);
        // 小区名属于客户信息，默认不写进照片，只有师傅显式打开才带
        $wm['showProject'] = !empty($p['watermark']['showProject']);
        $wm['photoMark'] = !isset($p['watermark']['photoMark']) || !empty($p['watermark']['photoMark']);
        $style = isset($p['watermark']['style']) && is_scalar($p['watermark']['style'])
            ? (string)$p['watermark']['style'] : 'record';
        $wm['style'] = in_array($style, ['record', 'card', 'tag', 'tile', 'bar', 'corner'], true) ? $style : 'record';
        $opacity = isset($p['watermark']['opacity']) && is_scalar($p['watermark']['opacity'])
            ? (string)$p['watermark']['opacity'] : 'normal';
        $wm['opacity'] = in_array($opacity, ['light', 'normal', 'strong'], true) ? $opacity : 'normal';
        $out['watermark'] = $wm;
    }
    // 「关于我们」正文：条目存结构化数组，不存多行文本 ——
    // mp_clean_text 会清掉换行符，多行字符串上云再拉回来会被压成一行。
    if (isset($p['about']) && is_array($p['about'])) {
        $about = [];
        foreach (['intro' => 200, 'service' => 120, 'hours' => 30] as $k => $max) {
            $about[$k] = isset($p['about'][$k]) && is_scalar($p['about'][$k])
                ? mp_clean_text($p['about'][$k], $max) : '';
        }
        foreach (['adv', 'flow', 'quality'] as $k) {
            $items = [];
            if (isset($p['about'][$k]) && is_array($p['about'][$k])) {
                foreach ($p['about'][$k] as $it) {
                    if (!is_array($it)) {
                        continue;
                    }
                    $t = isset($it['t']) && is_scalar($it['t']) ? mp_clean_text($it['t'], 12) : '';
                    if ($t === '') {
                        continue;
                    }
                    $d = isset($it['d']) && is_scalar($it['d']) ? mp_clean_text($it['d'], 40) : '';
                    $items[] = ['t' => $t, 'd' => $d];
                    if (count($items) >= 12) {
                        break;
                    }
                }
            }
            // 空数组也要落库：显式清空＝这一栏不展示，不能退回客户端内置默认
            $about[$k] = $items;
        }
        $out['about'] = $about;
    }
    return $out;
}

function mp_company_profile(PDO $pdo, $companyId)
{
    ensure_company_settings($pdo);
    $stmt = $pdo->prepare(
        'SELECT config_value FROM company_settings WHERE company_id = ? AND config_key = \'profile\' LIMIT 1'
    );
    $stmt->execute([mp_company_id($companyId)]);
    $raw = $stmt->fetchColumn();
    $p = is_string($raw) ? json_decode($raw, true) : null;
    return is_array($p) ? $p : [];
}

function mp_invite_code()
{
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $s = '';
    for ($i = 0; $i < 8; $i++) {
        try {
            $s .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        } catch (Throwable $e) {
            $s .= $alphabet[mt_rand(0, strlen($alphabet) - 1)];
        }
    }
    return $s;
}

// 公司配置：先取 default 公司的值，再用本公司配置覆盖。
// 这样新公司只需要改有差异的项，全局调价仍然能一次生效。
function mp_quote_config(PDO $pdo, $companyId = 'default')
{
    ensure_quote_config($pdo);
    $companyId = mp_company_id($companyId);
    $stmt = $pdo->prepare('SELECT company_id, config_key, config_value FROM quote_config WHERE company_id IN (?, ?)');
    $stmt->execute([$companyId, 'default']);
    $map = [];
    foreach ($stmt->fetchAll() as $row) {
        $key = $row['config_key'];
        if ($row['company_id'] === 'default' && array_key_exists($key, $map)) {
            continue;
        }
        $decoded = json_decode($row['config_value'], true);
        $map[$key] = $decoded !== null ? $decoded : $row['config_value'];
    }
    return $map;
}

// 调价权限：只认 private/config.php 里的 admin_openids 白名单。
// 没配置就是没人能改——宁可暂时不给调价，也不能让任意登录用户改全平台价格。
function mp_is_admin(array $conf, array $auth)
{
    $oid = isset($auth['oid']) ? (string)$auth['oid'] : '';
    return mp_is_global_admin($conf, $oid);
}

// 公司管理员：company_members.is_admin=1 才可改本公司配置。
// 全局白名单只对 default 公司兜底，避免老管理员升级后立刻失去调价入口。
function mp_is_company_admin(PDO $pdo, array $conf, array $auth)
{
    $oid = isset($auth['oid']) ? (string)$auth['oid'] : '';
    if ($oid === '') {
        return false;
    }
    ensure_company_members($pdo);
    $stmt = $pdo->prepare('SELECT is_admin FROM company_members WHERE openid = ? LIMIT 1');
    $stmt->execute([$oid]);
    $flag = $stmt->fetchColumn();
    if ($flag !== false) {
        return intval($flag) === 1;
    }
    return mp_company_of($pdo, $auth) === 'default' && mp_is_admin($conf, $auth);
}

// 普通用户只看到计算口径与壁布单价，不下发方案项名单（default_keep 属于内部定价策略）。
function mp_quote_config_public(array $cfg)
{
    $out = [];
    foreach (['grade_factor', 'full_ratio', 'old_surcharge', 'mgmt_fee', 'room_factor', 'wallcloth_price'] as $k) {
        if (array_key_exists($k, $cfg)) {
            $out[$k] = $cfg[$k];
        }
    }
    return $out;
}

// 默认方案：每个空间默认计入哪些项目。存在 quote_config.default_keep 时以配置为准。
// 报价计算与「报价口径」页的方案编辑器共用这一份，避免两处口径漂移。
function mp_default_keep(array $cfg)
{
    if (isset($cfg['default_keep']) && is_array($cfg['default_keep'])) {
        return $cfg['default_keep'];
    }
    return [
        '厨房'   => ['铝扣板吊顶', '包下水管道', '包隔音棉', '拆除吊顶',
                     '瓷砖拆除', '拆除门洞', '倒角海棠角', '瓷砖填缝剂填缝', '墙面找平/拉毛', '封门口',
                     '墙面贴瓷砖', '墙面刷防水', '拆门',
                     '地面瓷砖拆除', '地面刷防水', '地面防水保护', '地面贴瓷砖', '过门石铺贴'],
        '卫生间' => ['铝扣板吊顶', '腻子铲除', '包下水管道', '包隔音棉', '拆除吊顶',
                     '瓷砖拆除', '拆除门洞', '倒角海棠角', '瓷砖填缝剂填缝', '墙面找平/拉毛', '封门口',
                     '墙面贴瓷砖', '墙面刷防水', '拆门',
                     '地面瓷砖拆除', '地面刷防水', '地面防水保护', '地面贴瓷砖', '过门石铺贴'],
        '阳台'   => ['铝扣板吊顶', '包下水管道', '包隔音棉', '拆除吊顶',
                     '腻子铲除', '瓷砖拆除', '新房素灰铲除', '倒角海棠角', '批腻子刷乳胶漆', '局部修补刷乳胶漆',
                     '瓷砖填缝剂填缝', '墙面找平/拉毛', '墙面贴瓷砖', '墙面刷防水', '拆门',
                     '地面瓷砖拆除', '地面刷防水', '地面防水保护', '地面贴瓷砖', '过门石铺贴', '地面成品保护'],
        '客厅'   => ['成品石膏线', '石膏线刷乳胶漆', '批腻子刷乳胶漆', '局部修补刷乳胶漆', '腻子铲除', '石膏板吊平顶', '拆除吊顶',
                     '窗帘盒', '新房素灰铲除',
                     '地面瓷砖拆除', '瓷砖填缝剂填缝', '地面贴瓷砖', '贴踢脚线', '地面成品保护'],
        '卧室'   => ['成品石膏线', '石膏线刷乳胶漆', '批腻子刷乳胶漆', '局部修补刷乳胶漆', '腻子铲除', '石膏板吊平顶', '拆除吊顶',
                     '窗帘盒', '新房素灰铲除', '拆除门洞', '封门口', '拆门',
                     '地面瓷砖拆除', '瓷砖填缝剂填缝', '地面贴瓷砖', '过门石铺贴', '贴踢脚线', '地面成品保护'],
        '餐厅'   => ['成品石膏线', '石膏线刷乳胶漆', '批腻子刷乳胶漆', '局部修补刷乳胶漆', '腻子铲除', '石膏板吊平顶', '拆除吊顶',
                     '新房素灰铲除', '拆除门洞', '封门口', '拆门',
                     '地面瓷砖拆除', '瓷砖填缝剂填缝', '地面贴瓷砖', '过门石铺贴', '贴踢脚线', '地面成品保护'],
        '其他'   => ['材料运费', '完工垃圾费(项)', '开关面板安装费', '地暖打压'],
    ];
}

// 主材项（瓷砖/门/地板等）在全包里由系数统一计提，不进默认方案，否则会重复计价。
function mp_main_material(array $cfg)
{
    if (isset($cfg['main_material']) && is_array($cfg['main_material'])) {
        return $cfg['main_material'];
    }
    return ['主材瓷砖', '门', '地面铺木地板', '贴木踢脚线', '地面木地板拆除'];
}

// 「报价口径」页的方案编辑器数据：按空间列出可挂载项目及其单价，并标出当前是否默认计入。
// 只给 admin，价目明细不外发给普通账号。
function mp_room_items(PDO $pdo, array $cfg, $companyId = 'default')
{
    $keep = mp_default_keep($cfg);
    $main = mp_main_material($cfg);
    ensure_company_item_price($pdo);
    $stmt = $pdo->prepare('
        SELECT rt.id AS room_id, rt.name AS room_name,
               c.id AS cat_id, c.name AS cat_name,
               i.id AS item_id, i.name AS item_name,
               COALESCE(cip.price, i.price) AS price, i.factor_type, i.description
        FROM roomtype_category_item x
        JOIN room_types rt ON rt.id = x.roomtype_id
        JOIN categories c ON c.id = x.category_id
        JOIN items i ON i.id = x.item_id
        LEFT JOIN company_item_price cip ON cip.item_id = i.id AND cip.company_id = ?
        WHERE c.is_enabled = 1
        ORDER BY rt.id, c.id, i.id
    ');
    $stmt->execute([mp_company_id($companyId)]);
    $rooms = [];
    foreach ($stmt as $r) {
        if (in_array($r['item_name'], $main, true)) {
            continue;
        }
        $rid = (int)$r['room_id'];
        $cid = (int)$r['cat_id'];
        if (!isset($rooms[$rid])) {
            $rooms[$rid] = ['id' => $rid, 'name' => $r['room_name'], 'cats' => []];
        }
        if (!isset($rooms[$rid]['cats'][$cid])) {
            $rooms[$rid]['cats'][$cid] = ['id' => $cid, 'name' => $r['cat_name'], 'items' => []];
        }
        $roomKeep = isset($keep[$r['room_name']]) ? $keep[$r['room_name']] : [];
        $rooms[$rid]['cats'][$cid]['items'][] = [
            'id'    => (int)$r['item_id'],
            'name'  => $r['item_name'],
            'price' => floatval($r['price']),
            'unit'  => $r['factor_type'],
            'desc'  => (string)$r['description'],
            'keep'  => in_array($r['item_name'], $roomKeep, true) ? 1 : 0,
        ];
    }
    $out = [];
    foreach ($rooms as $room) {
        $room['cats'] = array_values($room['cats']);
        $out[] = $room;
    }
    return $out;
}

// 全包主材明细：价格按 2608 表格「主材及其他」口计提。
// basis 决定数量来源：wet_tile=厨卫阳墙地砖、dry_floor=客卧餐地面、tile_total=美缝（仅 v7 及以前）、lump=按项。
// v8 起「美缝」这一行不再进主材，只作为砖缝处理的单价来源。
function mp_main_material_plan(array $cfg)
{
    if (isset($cfg['main_material_plan']) && is_array($cfg['main_material_plan']) && $cfg['main_material_plan']) {
        return $cfg['main_material_plan'];
    }
    return [
        ['name' => '厨房卫生间阳台墙地砖', 'price' => 85,  'basis' => 'wet_tile',   'unit' => '㎡', 'desc' => '40x80墙砖广东砖，含瓷砖粘接剂、背涂胶'],
        ['name' => '客厅卧室地面地砖',     'price' => 75,  'basis' => 'dry_floor',  'unit' => '㎡', 'desc' => '8080地砖广东瓷砖'],
        ['name' => '美缝',                 'price' => 25,  'basis' => 'tile_total', 'unit' => '㎡', 'desc' => '墙地砖美缝'],
        ['name' => '开关插座',             'price' => 1000, 'basis' => 'lump',       'unit' => '项', 'desc' => '开关插座面板一套'],
    ];
}

// 水电改造按户计一次，单价可在 quote_config.water_electric 覆盖。
function mp_water_electric(array $cfg)
{
    $d = isset($cfg['water_electric']) && is_array($cfg['water_electric']) ? $cfg['water_electric'] : [];
    return [
        'name'  => isset($d['name']) ? (string)$d['name'] : '水电改造',
        'price' => isset($d['price']) ? floatval($d['price']) : 2500,
        'desc'  => isset($d['desc']) ? (string)$d['desc'] : '10个以内插座改造，每增加一个加150元',
    ];
}

// 量房页的房间名（主卧/次卧/书房/玄关…）归到价目表里的 7 个空间。
function mp_room_type_of($name)
{
    $n = (string)$name;
    if (strpos($n, '厨') !== false) return '厨房';
    if (strpos($n, '卫') !== false || strpos($n, '浴') !== false) return '卫生间';
    if (strpos($n, '阳') !== false || strpos($n, '露') !== false) return '阳台';
    if (strpos($n, '餐') !== false) return '餐厅';
    if (strpos($n, '卧') !== false || strpos($n, '书房') !== false || strpos($n, '儿童') !== false) return '卧室';
    // 玄关/走廊/衣帽间按「餐厅」的干区口径：归「其他」会让整间面积零计价
    if (strpos($n, '客厅') !== false) return '客厅';
    if (strpos($n, '玄关') !== false || strpos($n, '门厅') !== false || strpos($n, '走廊') !== false
        || strpos($n, '过道') !== false || strpos($n, '衣帽') !== false || strpos($n, '储物') !== false) {
        return '餐厅';
    }
    // 自定义房名（茶室/影音室等）也按餐厅干区口径：落到「其他」时面积、做法、更换项都不计价。
    // 「其他」只保留按户费用（材料运费等），由计算时单独注入，不再承接实际房间。
    return '餐厅';
}

// 逐间拆除记录累加：rooms 与 demo_rooms 两条入参共用，避免两处口径走散。
function mp_add_demo(&$demoByType, &$ceilingByType, $demoType, $demo)
{
    if (!is_array($demo)) return;
    foreach ($demo as $d) {
        if (!is_array($d) || !isset($d['k'])) continue;
        $dk = (string)$d['k'];
        $dq = isset($d['q']) ? floatval($d['q']) : 0;
        if ($dq <= 0 || $dq > 500) continue;
        if (!isset($demoByType[$demoType])) $demoByType[$demoType] = [];
        $demoByType[$demoType][$dk] = (isset($demoByType[$demoType][$dk]) ? $demoByType[$demoType][$dk] : 0) + $dq;
        // 吊顶按「项」计，两间卧室都拆就要收两次，得单独记间数
        if ($dk === 'ceiling') {
            if (!isset($ceilingByType[$demoType])) $ceilingByType[$demoType] = 0;
            $ceilingByType[$demoType]++;
        }
    }
}

// 只有汇总面积、没有逐间尺寸时，周长只能估算：
// 湿区按正方形 4√A；客卧餐按 2608 表格的经验值 1.15m 周长/㎡（70㎡ → 约 80m）。
function mp_est_perimeter($type, $floor)
{
    if ($floor <= 0) return 0;
    if ($type === '厨房' || $type === '卫生间' || $type === '阳台') {
        return 4 * sqrt($floor);
    }
    return $floor * 1.15;
}

// 房间实例：一行对应量房页的一间房。floor 地面面积，peri 地面周长。
function mp_add_room_instance(&$inst, $type, $floor, $peri)
{
    if ($floor <= 0) return;
    if (!isset($inst[$type])) $inst[$type] = [];
    $inst[$type][] = ['floor' => $floor, 'peri' => $peri];
}

// 按项目名取价目行（门这类项目只挂在部分空间下，做更换项时要跨空间找）
function mp_price_by_name(array $rows, $name)
{
    foreach ($rows as $r) {
        if ($r['item_name'] === $name) return $r;
    }
    return null;
}

// 往房间明细里写一行；同房间同分类同名项目合并数量，
// 避免「石膏线+踢脚线」这类撞到同一价目时出现两行重复。
function mp_put_item(&$rooms, $roomName, array $row, $qty, array $extra = [])
{
    if ($qty <= 0) return false;
    $price = floatval($row['price']);
    if ($price <= 0) return false;
    $rid = (int)$row['room_id'];
    $cid = $row['cat_id'];
    if (!isset($rooms[$rid])) {
        $rooms[$rid] = ['name' => $roomName, 'cats' => []];
    }
    if (!isset($rooms[$rid]['cats'][$cid])) {
        $rooms[$rid]['cats'][$cid] = ['name' => $row['cat_name'], 'items' => []];
    }
    foreach ($rooms[$rid]['cats'][$cid]['items'] as $i => $it) {
        if ($it['name'] !== $row['item_name']) continue;
        $nq = round($it['qty'] + $qty, 1);
        $rooms[$rid]['cats'][$cid]['items'][$i] = array_merge($it, [
            'qty'      => $nq,
            'subtotal' => round($nq * $price, 0),
        ], $extra);
        return true;
    }
    $rooms[$rid]['cats'][$cid]['items'][] = array_merge([
        'name'     => $row['item_name'],
        'price'    => $price,
        'unit'     => $row['factor_type'],
        'qty'      => round($qty, 1),
        'subtotal' => round($qty * $price, 0),
        'desc'     => $row['description'],
    ], $extra);
    return true;
}

// v2 计价：先按房间算地面/墙面/顶面工程量，再套默认方案项与主材明细。
// 口径（与 2608 表格对齐）：
//   厨卫阳墙面 = 地面周长 × 2.4；客卧餐墙面 = 地面面积 × 3；
//   顶面 = 地面面积（非湿区合计即全屋顶面）；防水/保护按地面；石膏线/踢脚线按周长。
function mp_calc_quote_rooms(PDO $pdo, $body, $companyId = 'default')
{
    $area  = isset($body['area']) ? floatval($body['area']) : 0;
    $old   = isset($body['old']) ? intval($body['old']) : 0;
    $mode  = isset($body['mode']) ? trim((string)$body['mode']) : 'full';
    $grade = isset($body['grade']) ? trim((string)$body['grade']) : 'mid';
    if (!in_array($mode, ['full', 'half'], true)) $mode = 'full';
    if (!in_array($grade, ['eco', 'mid', 'lux'], true)) $grade = 'mid';

    $cfg = mp_quote_config($pdo, $companyId);
    $GRADE_FACTOR = isset($cfg['grade_factor']) && is_array($cfg['grade_factor'])
        ? $cfg['grade_factor']
        : ['eco' => 0.85, 'mid' => 1.0, 'lux' => 1.25];
    $OLD_SURCHARGE = isset($cfg['old_surcharge']) ? floatval($cfg['old_surcharge']) : 1.1;
    $MGMT_FEE = isset($cfg['mgmt_fee']) ? floatval($cfg['mgmt_fee']) : 1.05;
    $ROOM_FACTOR = isset($cfg['room_factor']) && is_array($cfg['room_factor'])
        ? $cfg['room_factor']
        : [3 => 0.08, 4 => 0.06, 5 => 0.05, 6 => 0.25, 7 => 0.30, 8 => 0.10, 9 => 0.16];
    $DEFAULT_KEEP = mp_default_keep($cfg);
    $MAIN_MATERIAL = mp_main_material($cfg);

    // v3：量房页逐间记录了「要拆什么、拆多少」，拆除项以现场记录为准；
    // v2 客户端不传 demo，仍按默认方案自动生成拆除项。
    $ver = isset($body['calc_ver']) ? intval($body['calc_ver']) : 2;
    // v8：逐间选择砖缝处理（美缝/填缝）。选了美缝的空间按墙地砖面积计美缝，
    // 并扣掉默认方案里同空间的瓷砖填缝剂；v7 及以前保持原来的「全屋美缝＋填缝」口径。
    $jointByType = [];
    // v5：全包主材可自选，未选中的名字从主材明细里剔除（不选=报价不包含）
    $mainExclude = [];
    if ($ver >= 5 && isset($body['main_exclude']) && is_array($body['main_exclude'])) {
        foreach ($body['main_exclude'] as $mn) {
            if (is_string($mn) && $mn !== '') $mainExclude[] = $mn;
        }
    }
    // v8 起美缝是砖缝处理里的施工项，不再依赖主材方案；旧草稿显式排除时仍整个不算。
    // 单价沿用主材方案里「美缝」的配置，缺省 25 元/㎡。
    $seamQuoted = !in_array('美缝', $mainExclude, true);
    $seamPrice = 25;
    foreach (mp_main_material_plan($cfg) as $p) {
        if (isset($p['name']) && $p['name'] === '美缝') {
            $seamPrice = isset($p['price']) ? floatval($p['price']) : 25;
            break;
        }
    }
    $demoByType = [];
    $ceilingByType = [];
    // v5+：拆除记录单独下发，和面积口径解耦。面积切「手动录入」时 rooms 不发，
    // 拆除仍要按现场记录计价；demo_done=1 表示「记录即全部」，
    // 没记录的空间拆除按 0，不再套默认整间拆除。
    $demoDone = ($ver >= 5 && !empty($body['demo_done']));
    $demoRoomsIn = null;
    if ($ver >= 5 && isset($body['demo_rooms']) && is_array($body['demo_rooms'])) {
        $demoRoomsIn = $body['demo_rooms'];
        foreach ($demoRoomsIn as $dr) {
            if (!is_array($dr) || !isset($dr['demo'])) continue;
            $demoType = mp_room_type_of(isset($dr['t']) ? $dr['t'] : '');
            mp_add_demo($demoByType, $ceilingByType, $demoType, $dr['demo']);
        }
    }
    $cabinetLen = 0;
    // 做法（干区地面木地板 / 墙面壁布）与更换项，都按房间类型归并
    $finishByType = [];
    $repByType = [];
    $supplied = [];
    $REP_META = [
        'door'    => ['门', '樘'],
        'window'  => ['窗', '㎡'],
        'cabinet' => ['橱柜（定做）', '米'],
        'fixture' => ['洁具（新）', '件'],
    ];
    $REP_MAX = ['door' => 30, 'window' => 200, 'cabinet' => 60, 'fixture' => 30];
    // 设备：马桶/洗手池/花洒/浴霸/地漏/阀门。价目表没有这些行，
    // 单价由师傅在量房/报价页按现场选样确认，留空则列待确认。
    $DEV_META = [
        'toilet'     => ['马桶', '套'],
        'basin'      => ['洗手池', '套'],
        'shower'     => ['花洒', '套'],
        'heater'     => ['浴霸', '台'],
        'floorDrain' => ['地漏', '个'],
        'valve'      => ['阀门', '个'],
    ];
    $DEV_MAX = ['toilet' => 30, 'basin' => 30, 'shower' => 30,
        'heater' => 30, 'floorDrain' => 60, 'valve' => 60];
    $deviceList = [];
    $DRY_TYPES = ['客厅' => 1, '卧室' => 1, '餐厅' => 1];
    $WET_TYPES = ['厨房' => 1, '卫生间' => 1, '阳台' => 1];
    // 做法选「不动」时从默认方案里扣掉的项目（名字与价目表一致）。
    // 地面组按地面面积扣，墙面组按墙面面积扣；墙面刷防水历史口径按地面计量，单独处理。
    $FINISH_FLOOR_ITEMS = ['地面贴瓷砖', '瓷砖填缝剂填缝', '地面找平',
        '地面刷防水', '地面防水保护', '过门石铺贴'];
    $FINISH_WALL_ITEMS = ['墙面贴瓷砖', '墙面找平/拉毛', '倒角海棠角', '墙面刷防水',
        '批腻子刷乳胶漆', '局部修补刷乳胶漆', '墙面刷胶', '墙面拉毛'];

    // 报价前确认的开关面板：填了点位与单价就替换默认的 1000 元/项，
    // 没填仍走主材计划里的默认行，老客户端行为不变。
    $switchIn = isset($body['switch_panel']) && is_array($body['switch_panel']) ? $body['switch_panel'] : [];
    $switchCount = isset($switchIn['count']) ? intval($switchIn['count']) : 0;
    $switchPrice = isset($switchIn['price']) ? round(floatval($switchIn['price']), 2) : 0;
    $switchBrand = isset($switchIn['brand']) ? trim((string)$switchIn['brand']) : '';
    $switchBrand = function_exists('mb_substr') ? mb_substr($switchBrand, 0, 12, 'UTF-8') : substr($switchBrand, 0, 12);
    if ($switchCount < 0) $switchCount = 0;
    if ($switchCount > 200) $switchCount = 200;
    if ($switchPrice < 0) $switchPrice = 0;
    if ($switchPrice > 1000) $switchPrice = 1000;
    if ($switchCount <= 0 || $switchPrice <= 0) { $switchCount = 0; $switchPrice = 0; }

    // 窗/洁具价目：价目表暂无对应行，允许客户端按现场确认的单价覆盖，
    // 客户端没传时读 quote_config 的 window_price / fixture_price。
    $repIn = isset($body['rep_prices']) && is_array($body['rep_prices']) ? $body['rep_prices'] : [];
    $winPrice = isset($repIn['window']) ? floatval($repIn['window']) : 0;
    if ($winPrice <= 0 && isset($cfg['window_price'])) $winPrice = floatval($cfg['window_price']);
    if ($winPrice < 0) $winPrice = 0;
    if ($winPrice > 5000) $winPrice = 5000;
    $fixPrice = isset($repIn['fixture']) ? floatval($repIn['fixture']) : 0;
    if ($fixPrice <= 0 && isset($cfg['fixture_price'])) $fixPrice = floatval($cfg['fixture_price']);
    if ($fixPrice < 0) $fixPrice = 0;
    if ($fixPrice > 50000) $fixPrice = 50000;
    // 壁布价目表暂无对应行：默认 45 元/㎡，quote_config.wallcloth_price 可覆盖，0 表示仍按选样另计。
    $wallclothPrice = isset($cfg['wallcloth_price']) ? floatval($cfg['wallcloth_price']) : 45;
    if ($wallclothPrice < 0) $wallclothPrice = 0;
    if ($wallclothPrice > 1000) $wallclothPrice = 1000;

    // v4：报价卡按项目合计录门/窗/设备/水电点位。
    // 带了 mat_plan 就以它为准，不再吃逐间的门/窗更换项与设备，避免重复计价。
    $matPlan = null;
    $useMat = false;
    $matDoors = [];
    $matWin = null;
    $matDevices = [];
    $matWater = [];
    if ($ver >= 4 && isset($body['mat_plan']) && is_array($body['mat_plan'])) {
        $matPlan = $body['mat_plan'];
        $useMat = true;
        $DOOR_META = [
            'wood'  => ['木门', '樘', 30],
            'alloy' => ['平开门', '樘', 30],
            'slide' => ['推拉门', '㎡', 200],
        ];
        if (isset($matPlan['doors']) && is_array($matPlan['doors'])) {
            foreach ($matPlan['doors'] as $d) {
                if (!is_array($d) || !isset($d['t']) || !isset($DOOR_META[$d['t']])) continue;
                $dq = isset($d['q']) ? floatval($d['q']) : 0;
                $maxQ = $DOOR_META[$d['t']][2];
                if ($dq <= 0 || $dq > $maxQ) continue;
                $dp = isset($d['p']) ? round(floatval($d['p']), 2) : 0;
                if ($dp < 0) $dp = 0;
                if ($dp > 50000) $dp = 50000;
                $matDoors[] = [
                    't' => (string)$d['t'], 'qty' => round($dq, 1), 'price' => $dp,
                    's' => (isset($d['s']) && $d['s'] === 'a') ? 'a' : 'b',
                ];
            }
        }
        if (isset($matPlan['window']) && is_array($matPlan['window'])) {
            $wq = isset($matPlan['window']['q']) ? floatval($matPlan['window']['q']) : 0;
            if ($wq > 0 && $wq <= 200) {
                $wp = isset($matPlan['window']['p']) ? round(floatval($matPlan['window']['p']), 2) : 0;
                if ($wp < 0) $wp = 0;
                if ($wp > 5000) $wp = 5000;
                $matWin = [
                    'qty' => round($wq, 1), 'price' => $wp,
                    's' => (isset($matPlan['window']['s']) && $matPlan['window']['s'] === 'a') ? 'a' : 'b',
                ];
            }
        }
        if (isset($matPlan['devices']) && is_array($matPlan['devices'])) {
            foreach ($matPlan['devices'] as $dv) {
                if (!is_array($dv) || !isset($dv['k']) || !isset($DEV_META[$dv['k']])) continue;
                $dq = isset($dv['q']) ? floatval($dv['q']) : 0;
                if ($dq <= 0 || $dq > $DEV_MAX[$dv['k']]) continue;
                $dp = isset($dv['p']) ? round(floatval($dv['p']), 2) : 0;
                if ($dp < 0) $dp = 0;
                if ($dp > 50000) $dp = 50000;
                $matDevices[] = [
                    'k' => (string)$dv['k'], 'qty' => round($dq, 1), 'price' => $dp,
                    's' => (isset($dv['s']) && $dv['s'] === 'b') ? 'b' : 'a',
                ];
            }
        }
        if (isset($matPlan['water']) && is_array($matPlan['water'])) {
            $WMETA = ['strong' => '强电点位改造', 'weak' => '弱电点位改造', 'pipe' => '水路点位改造'];
            foreach ($matPlan['water'] as $w) {
                if (!is_array($w) || !isset($w['k']) || !isset($WMETA[$w['k']])) continue;
                $wq = isset($w['q']) ? floatval($w['q']) : 0;
                if ($wq <= 0 || $wq > 500) continue;
                $wp = isset($w['p']) ? round(floatval($w['p']), 2) : 0;
                if ($wp < 0) $wp = 0;
                if ($wp > 5000) $wp = 5000;
                $matWater[] = ['k' => (string)$w['k'], 'name' => $WMETA[$w['k']], 'qty' => round($wq, 1), 'price' => $wp];
            }
        }
    }

    // 房间实例：优先逐间尺寸（量房页），否则用四个汇总面积按方形估算周长
    $inst = [];
    $perRoom = false;
    $roomsIn = isset($body['rooms']) && is_array($body['rooms']) ? $body['rooms'] : [];
    foreach ($roomsIn as $r) {
        if (!is_array($r)) continue;
        $type = mp_room_type_of(isset($r['t']) ? $r['t'] : (isset($r['name']) ? $r['name'] : ''));
        if ($ver >= 3 && $demoRoomsIn === null) {
            // 拆除项按房间所属的干区类型计价，数量来自现场记录，不受面积归属影响。
            if (isset($r['demo'])) {
                mp_add_demo($demoByType, $ceilingByType, $type, $r['demo']);
            }
        }
        // 设备数量不依赖房间尺寸，必须在尺寸校验前收进来，
        // 否则面积没填的房间，马桶/地漏会整批丢失。
        if (!$useMat && $ver >= 3 && isset($r['dev']) && is_array($r['dev'])) {
            foreach ($r['dev'] as $dv) {
                if (!is_array($dv) || !isset($dv['k'])) continue;
                $dk = (string)$dv['k'];
                if (!isset($DEV_META[$dk])) continue;
                $dq = isset($dv['q']) ? floatval($dv['q']) : 0;
                if ($dq <= 0 || $dq > $DEV_MAX[$dk]) continue;
                $dp = isset($dv['p']) ? round(floatval($dv['p']), 2) : 0;
                if ($dp < 0) $dp = 0;
                if ($dp > 50000) $dp = 50000;
                $deviceList[] = [
                    'room'  => $type,
                    'k'     => $dk,
                    'qty'   => round($dq, 1),
                    'price' => $dp,
                    's'     => (isset($dv['s']) && $dv['s'] === 'b') ? 'b' : 'a',
                ];
            }
        }
        $l = isset($r['l']) ? floatval($r['l']) : 0;
        $w = isset($r['w']) ? floatval($r['w']) : 0;
        if ($l <= 0 || $w <= 0 || $l > 50 || $w > 50) continue;
        $floor = $l * $w;
        if ($ver >= 3) {
            // 做法按房间类型汇总：wood/wallcloth 换项，none 记下要扣掉的面积
            $f = isset($finishByType[$type]) ? $finishByType[$type]
                : ['wood' => 0, 'wallcloth' => 0, 'skipFloor' => 0, 'skipWall' => 0, 'skipWallFloor' => 0,
                   'paintWall' => 0, 'paintFloor' => 0, 'paintPeri' => 0,
                   'repair' => 0, 'repairFloor' => 0];
            $touched = false;
            $isWet = isset($WET_TYPES[$type]);
            if (isset($r['floor'])) {
                if ($r['floor'] === 'none') {
                    $f['skipFloor'] += $floor;
                    $touched = true;
                } elseif ($r['floor'] === 'wood' && isset($DRY_TYPES[$type])) {
                    $f['wood'] += $floor;
                    $touched = true;
                }
            }
            if (isset($r['wall'])) {
                if ($r['wall'] === 'none') {
                    // 湿区墙面=周长×2.4、干区=地面×3，与默认方案同一口径
                    $f['skipWall'] += $isWet ? 2 * ($l + $w) * 2.4 : $floor * 3;
                    $f['skipWallFloor'] += $floor;
                    $touched = true;
                } elseif ($r['wall'] === 'wallcloth' && isset($DRY_TYPES[$type])) {
                    $f['wallcloth'] += $floor;
                    $touched = true;
                } elseif ($ver >= 9 && $type === '阳台' && $r['wall'] === 'paint') {
                    // 阳台墙面改乳胶漆：墙砖链路整段让位，只按这块墙面计乳胶漆
                    $f['paintWall'] += 2 * ($l + $w) * 2.4;
                    $f['paintFloor'] += $floor;
                    $f['paintPeri'] += 2 * ($l + $w);
                    $touched = true;
                }
            }
            // v9 局部修补：干区默认刷漆、阳台只有选了乳胶漆才有刷漆面，量房勾选才计
            if ($ver >= 9 && !empty($r['repair'])) {
                $paintWallOk = $type === '阳台'
                    ? (isset($r['wall']) && $r['wall'] === 'paint')
                    : (!isset($r['wall']) || $r['wall'] === 'paint');
                if ($paintWallOk) {
                    $f['repair'] += $isWet ? 2 * ($l + $w) * 2.4 : $floor * 3;
                    $f['repairFloor'] += $floor;
                    $touched = true;
                }
            }
            if ($touched) $finishByType[$type] = $f;
            // v8 砖缝：只有贴砖地面才有效；湿区墙面也贴砖时，美缝面积一并含墙面
            if ($ver >= 8 && isset($r['joint']) && $r['joint'] === 'seam') {
                $floorTile = !isset($r['floor']) || $r['floor'] === 'tile';
                if ($floorTile) {
                    if (!isset($jointByType[$type])) $jointByType[$type] = ['floor' => 0, 'wall' => 0];
                    $jointByType[$type]['floor'] += $floor;
                    $wallTile = $isWet && (!isset($r['wall']) || $r['wall'] === 'tile');
                    if ($wallTile) $jointByType[$type]['wall'] += 2 * ($l + $w) * 2.4;
                }
            }
            // 更换项：含报价的进计价，甲供的只进清单
            if (isset($r['rep']) && is_array($r['rep'])) {
                foreach ($r['rep'] as $rp) {
                    if (!is_array($rp) || !isset($rp['k'])) continue;
                    $rk = (string)$rp['k'];
                    if (!isset($REP_META[$rk])) continue;
                    // v4 的门窗已按项目合计走 mat_plan，逐间记录不再重复计价
                    if ($useMat && ($rk === 'door' || $rk === 'window')) continue;
                    $rq = isset($rp['q']) ? floatval($rp['q']) : 0;
                    if ($rq <= 0 || $rq > $REP_MAX[$rk]) continue;
                    $rs = isset($rp['s']) && $rp['s'] === 'b' ? 'b' : 'a';
                    if ($rs === 'b') {
                        if (!isset($repByType[$type])) $repByType[$type] = [];
                        $repByType[$type][$rk] = (isset($repByType[$type][$rk]) ? $repByType[$type][$rk] : 0) + $rq;
                        if ($rk === 'cabinet') $cabinetLen += $rq;
                    } else {
                        $supplied[] = [
                            'room' => $type, 'k' => $rk,
                            'name' => $REP_META[$rk][0], 'unit' => $REP_META[$rk][1],
                            'qty'  => round($rq, 1),
                        ];
                    }
                }
            }
            // 旧客户端只传 cabinet：按含报价处理，避免新旧混用时漏价
            $cab = isset($r['cabinet']) ? floatval($r['cabinet']) : 0;
            if ($cab > 0 && $cab <= 60 && empty($repByType[$type]['cabinet'])) {
                if (!isset($repByType[$type])) $repByType[$type] = [];
                $repByType[$type]['cabinet'] = $cab;
                $cabinetLen += $cab;
            }
        }
        mp_add_room_instance($inst, $type, $floor, 2 * ($l + $w));
        $perRoom = true;
    }

    $areaMode = 'build';
    if (!$perRoom) {
        $d = isset($body['detail']) && is_array($body['detail']) ? $body['detail'] : null;
        $inner = 0;
        if ($d) {
            $inner = max(0, floatval(isset($d['k']) ? $d['k'] : 0))
                + max(0, floatval(isset($d['b']) ? $d['b'] : 0))
                + max(0, floatval(isset($d['l']) ? $d['l'] : 0))
                + max(0, floatval(isset($d['bal']) ? $d['bal'] : 0));
        }
        if ($d && $inner >= 16 && $inner <= 1600) {
            $areaMode = 'detail';
            $area = round($inner * 1.25);
            $k = max(0, floatval(isset($d['k']) ? $d['k'] : 0));
            $b = max(0, floatval(isset($d['b']) ? $d['b'] : 0));
            $l = max(0, floatval(isset($d['l']) ? $d['l'] : 0));
            $bal = max(0, floatval(isset($d['bal']) ? $d['bal'] : 0));
            if ($k > 0) mp_add_room_instance($inst, '厨房', $k, mp_est_perimeter('厨房', $k));
            if ($b > 0) {
                // 汇总面积里没有每卫面积：按卫生间数量均分，单项类才能按间计数
                $bn = isset($body['bath_count']) ? intval($body['bath_count']) : 1;
                if ($bn < 1) $bn = 1;
                if ($bn > 3) $bn = 3;
                $each = $b / $bn;
                for ($i = 0; $i < $bn; $i++) {
                    mp_add_room_instance($inst, '卫生间', $each, mp_est_perimeter('卫生间', $each));
                }
            }
            if ($bal > 0) mp_add_room_instance($inst, '阳台', $bal, mp_est_perimeter('阳台', $bal));
            if ($l > 0) {
                $shares = [];
                $sum = 0;
                foreach ([6 => '客厅', 7 => '卧室', 8 => '餐厅'] as $rid => $name) {
                    if (isset($ROOM_FACTOR[$rid]) && $ROOM_FACTOR[$rid] > 0) {
                        $shares[$name] = floatval($ROOM_FACTOR[$rid]);
                        $sum += $shares[$name];
                    }
                }
                if ($sum > 0) {
                    foreach ($shares as $name => $share) {
                        $f = $l * $share / $sum;
                        mp_add_room_instance($inst, $name, $f, mp_est_perimeter($name, $f));
                    }
                }
            }
        } else {
            // 建面口径：按固定占比拆到各空间（其他项目按户计，不占面积）
            $names = [];
            foreach ([3 => '厨房', 4 => '卫生间', 5 => '阳台', 6 => '客厅', 7 => '卧室', 8 => '餐厅'] as $rid => $name) {
                $names[$rid] = $name;
            }
            foreach ($names as $rid => $name) {
                if (!isset($ROOM_FACTOR[$rid])) continue;
                $f = $area * floatval($ROOM_FACTOR[$rid]);
                mp_add_room_instance($inst, $name, $f, mp_est_perimeter($name, $f));
            }
        }
    }
    if ($area < 20 || $area > 2000) {
        mp_json(['ok' => 0, 'msg' => 'area out of range'], 400);
    }

    // 其他项目按户计一次（材料运费/垃圾费/面板安装等），与面积无关
    if (!isset($inst['其他'])) $inst['其他'] = [['floor' => 0, 'peri' => 0]];

    $wetSet = $WET_TYPES;
    $sumWetFloor = 0;
    $sumWetWall = 0;
    $sumDryFloor = 0;
    foreach ($inst as $type => $list) {
        foreach ($list as $x) {
            if (isset($wetSet[$type])) {
                $sumWetFloor += $x['floor'];
                $sumWetWall += $x['peri'] * 2.4;
            } elseif ($type !== '其他') {
                $sumDryFloor += $x['floor'];
            }
        }
    }

    // 做法面积合计：木地板按地面面积扣地砖；壁布按「墙面」扣乳胶漆（干区墙面 = 地面×3）。
    // 「不动」单独累计：地面/墙面各自要扣的工程量，湿区与干区不能混算。
    $finishWood = 0;
    $finishWallcloth = 0;
    $skipDryFloor = 0;
    $skipWetFloor = 0;
    $skipWetWall = 0;
    // v9：阳台改乳胶漆的墙面不贴砖，主材瓷砖也要扣掉这块面积
    $finishPaintWall = 0;
    foreach ($finishByType as $ftype => $f) {
        $finishWood += $f['wood'];
        $finishWallcloth += $f['wallcloth'];
        $finishPaintWall += isset($f['paintWall']) ? $f['paintWall'] : 0;
        if (isset($wetSet[$ftype])) {
            $skipWetFloor += $f['skipFloor'];
            $skipWetWall += $f['skipWall'];
        } elseif ($ftype !== '其他') {
            $skipDryFloor += $f['skipFloor'];
        }
    }
    $wallclothWall = round($finishWallcloth * 3, 1);

    $rawRows = mp_price_rows($pdo, $companyId);

    // 拆改计价映射：现场记的拆除项按同名价目行计价，名字必须完全一致
    $DEMO_ITEMS = [
        'tileFloor'   => ['地面瓷砖拆除'],
        'woodFloor'   => ['地面木地板拆除'],
        'tileWall'    => ['瓷砖拆除'],
        'putty'       => ['腻子铲除'],
        'ceiling'     => ['拆除吊顶'],
        'cornice'     => ['石膏线，踢脚线拆除(m)'],
        'skirting'    => ['石膏线，踢脚线拆除(m)'],
        'partition'   => ['10cm轻质墙拆除(㎡)', '砸墙（宽度≤50cm＞20cm)(项)', '砸墙（宽度≤20cm)(项)'],
        'door'        => ['拆门', '木质门窗套拆除(项)'],
        'window'      => ['木质门窗套拆除(项)'],
        'radiator'    => ['暖气移位（组）'],
        'wallCabinet' => ['拆吊柜'],
        'cabinet'     => ['拆旧橱柜'],
        'toilet'      => ['拆马桶'],
        'basin'       => ['拆洗手盆'],
        'shower'      => ['拆花洒'],
        'pipeBox'     => ['拆包管'],
    ];
    $demoIndex = [];
    foreach ($rawRows as $r) {
        $rn = $r['room_name'];
        if (!isset($demoIndex[$rn])) $demoIndex[$rn] = [];
        if (!isset($demoIndex[$rn][$r['item_name']])) $demoIndex[$rn][$r['item_name']] = $r;
    }
    // v5：报价页项目级自选拆除清单优先于逐间量房 demo；
    // 逐项挑一个价目表挂得上的空间计价，挂不上的进待确认，不凭空定价。
    // 清单一旦提交（空数组=整户不做拆除）就以它为准：不再给其他房间补默认「整间全拆」，
    // 否则勾几项会和其他房型的默认拆除重复计价。
    $demoPlanOverride = false;
    if ($ver >= 5 && isset($body['demo_plan']) && is_array($body['demo_plan'])) {
        $demoPlanOverride = true;
        $demoByType = [];
        $ceilingByType = [];
        $candTypes = ['客厅', '卫生间', '厨房', '阳台', '卧室', '餐厅'];
        foreach ($body['demo_plan'] as $dp) {
            if (!is_array($dp) || !isset($dp['k'])) continue;
            $k = (string)$dp['k'];
            if (!isset($DEMO_ITEMS[$k])) continue;
            $q = isset($dp['q']) ? floatval($dp['q']) : 0;
            if ($q <= 0) continue;
            $target = '';
            foreach ($candTypes as $ct) {
                foreach ($DEMO_ITEMS[$k] as $iname) {
                    if (isset($demoIndex[$ct][$iname])) { $target = $ct; break 2; }
                }
            }
            if ($target === '') $target = '客厅';
            if (!isset($demoByType[$target])) $demoByType[$target] = [];
            $demoByType[$target][$k] = (isset($demoByType[$target][$k]) ? $demoByType[$target][$k] : 0) + $q;
            if ($k === 'ceiling') $ceilingByType[$target] = (int)round($q);
        }
    }

    $rooms = [];
    // 美缝一间只出一行；填缝扣减按行独立计算，不依赖分类的遍历顺序
    $seamDone = [];
    foreach ($rawRows as $r) {
        $rid = (int)$r['room_id'];
        $roomName = $r['room_name'];
        $keep = isset($DEFAULT_KEEP[$roomName]) ? $DEFAULT_KEEP[$roomName] : [];
        if (!in_array($r['item_name'], $keep, true)) continue;
        // 新房不含拆除/铲除
        if (!$old && preg_match('/拆除|铲除|^拆/u', $r['item_name'])) continue;
        // v3：该区间已按现场记录拆改，不再套默认「整间全拆」
        // v5：整户提交了项目级拆除清单时，所有房型都按清单算，默认拆除一律让位
        // v5+：客户端声明「记录即全部」（demo_done）时，没记录的空间拆除按 0
        $hasDemo = $demoPlanOverride || $demoDone || ($ver >= 3 && !empty($demoByType[$roomName]));
        if ($hasDemo && preg_match('/拆除|铲除|^拆/u', $r['item_name'])) continue;
        if (!isset($inst[$roomName]) || !count($inst[$roomName])) continue;

        $list = $inst[$roomName];
        $count = count($list);
        $floorSum = 0;
        $periSum = 0;
        $wallSum = 0;
        $isWet = isset($wetSet[$roomName]);
        foreach ($list as $x) {
            $floorSum += $x['floor'];
            $periSum += $x['peri'];
            $wallSum += $isWet ? $x['peri'] * 2.4 : $x['floor'] * 3;
        }

        $ft = $r['factor_type'];
        if ($ft === '单项') {
            $qty = $roomName === '其他' ? 1 : $count;
        } elseif ($ft === '顶地') {
            $qty = round($floorSum, 1);
        } elseif ($ft === '周长') {
            $qty = round($periSum, 1);
        } elseif ($ft === '墙面') {
            $qty = strpos($r['item_name'], '防水') !== false
                ? round($floorSum, 1)
                : round($wallSum, 1);
        } else {
            $qty = 1;
        }
        // v3 做法：选了木地板/壁布的面积从默认瓷砖/乳胶漆里扣掉，
        // 对应的新做法在下面单独成行。同一条地面/墙面的配套项（填缝、局部修补）
        // 也要一起扣，否则铺了木地板还收地砖填缝、贴了壁布还收补漆。
        $fin = isset($finishByType[$roomName]) ? $finishByType[$roomName] : null;
        if ($fin) {
            // v6「不动」：把该空间默认方案里的地面/墙面项目扣掉
            $skipF = isset($fin['skipFloor']) ? $fin['skipFloor'] : 0;
            $skipW = isset($fin['skipWall']) ? $fin['skipWall'] : 0;
            $skipWF = isset($fin['skipWallFloor']) ? $fin['skipWallFloor'] : 0;
            if ($skipF > 0 && $ft === '顶地' && in_array($r['item_name'], $FINISH_FLOOR_ITEMS, true)) {
                $qty = round($qty - $skipF, 1);
            }
            if ($skipW > 0 && $ft === '墙面' && in_array($r['item_name'], $FINISH_WALL_ITEMS, true)) {
                // 墙面刷防水历史口径按地面面积计量，扣减也走地面面积
                $qty = round($qty - (strpos($r['item_name'], '防水') !== false ? $skipWF : $skipW), 1);
            }
            // 墙面刷防水的 factor_type 是「顶地」（按地面面积计），走不到上面的墙面分支：
            // 墙面选「不动」时这里单独扣掉，否则不做墙还照收防水。
            if ($skipWF > 0 && $r['item_name'] === '墙面刷防水') {
                $qty = round($qty - $skipWF, 1);
            }
            if ($fin['wood'] > 0 &&
                ($r['item_name'] === '地面贴瓷砖' ||
                 ($r['item_name'] === '瓷砖填缝剂填缝' && $ft === '顶地'))) {
                $qty = round($qty - $fin['wood'], 1);
            } elseif ($fin['wallcloth'] > 0 && $ft === '墙面' &&
                ($r['item_name'] === '批腻子刷乳胶漆' || $r['item_name'] === '局部修补刷乳胶漆')) {
                $qty = round($qty - $fin['wallcloth'] * 3, 1);
            }
        }
        // v9：阳台墙面贴砖/乳胶漆二选一（默认贴砖），局部修补按量房勾选计。
        // 默认方案里阳台同时挂着墙砖与乳胶漆两条链路，不在这里让位就会双收。
        if ($ver >= 9) {
            $fz = $fin ? $fin : ['paintWall' => 0, 'paintFloor' => 0, 'paintPeri' => 0,
                'repair' => 0, 'repairFloor' => 0];
            $isBal = $roomName === '阳台';
            if ($r['item_name'] === '局部修补刷乳胶漆') {
                // 没勾选就没有修补面积：墙面行按墙面面积、顶面行按地面面积，勾了才出
                $rArea = $ft === '顶地'
                    ? (isset($fz['repairFloor']) ? $fz['repairFloor'] : 0)
                    : (isset($fz['repair']) ? $fz['repair'] : 0);
                $qty = round($rArea, 1);
            } elseif ($ft === '墙面') {
                $paintWall = isset($fz['paintWall']) ? $fz['paintWall'] : 0;
                if ($isBal && $r['item_name'] === '批腻子刷乳胶漆') {
                    // 阳台只有选了乳胶漆的墙面才刷漆
                    $qty = round($paintWall, 1);
                } elseif ($isBal && $paintWall > 0 &&
                    (in_array($r['item_name'], $FINISH_WALL_ITEMS, true) ||
                     $r['item_name'] === '瓷砖填缝剂填缝')) {
                    // 只让贴砖配套项让位；腻子铲除/瓷砖拆除是旧墙现状，改刷漆也照拆
                    if (strpos($r['item_name'], '防水') !== false) {
                        // 墙面防水历史按地面计量：只算仍然贴砖的阳台地面
                        $paintFloor = isset($fz['paintFloor']) ? $fz['paintFloor'] : 0;
                        $qty = round($qty - $paintFloor, 1);
                    } else {
                        $qty = round($qty - $paintWall, 1);
                    }
                }
            } elseif ($ft === '顶地' && $isBal && $r['item_name'] === '墙面刷防水') {
                // 阳台改乳胶漆：墙砖链路的墙面防水让位，30cm 上翻已含在地面防水里
                $paintFloor = isset($fz['paintFloor']) ? $fz['paintFloor'] : 0;
                if ($paintFloor > 0) $qty = round($qty - $paintFloor, 1);
            } elseif ($ft === '周长' && $isBal && in_array($r['item_name'], $FINISH_WALL_ITEMS, true)) {
                // 倒角海棠角等按周长计的贴砖配套项，随乳胶漆墙面面积一起让位
                $paintPeri = isset($fz['paintPeri']) ? $fz['paintPeri'] : 0;
                if ($paintPeri > 0) $qty = round($qty - $paintPeri, 1);
            }
        }
        // v8：选了美缝的空间不再重复收瓷砖填缝剂；按该空间的填缝计量面扣减，
        // 并在地面填缝行同一分类里补一条美缝（半包/全包都含，属于砖缝处理）。
        $seamItem = null;
        if ($ver >= 8 && $seamQuoted && $r['item_name'] === '瓷砖填缝剂填缝' && isset($jointByType[$roomName])) {
            $jp = $jointByType[$roomName];
            if ($ft === '顶地' && $jp['floor'] > 0) {
                $qty = round($qty - $jp['floor'], 1);
            } elseif ($ft === '墙面' && $jp['wall'] > 0) {
                $qty = round($qty - $jp['wall'], 1);
            }
            if ($ft === '顶地' && !isset($seamDone[$roomName])) {
                $sq = round($jp['floor'] + $jp['wall'], 1);
                if ($sq > 0 && $seamPrice > 0) {
                    $seamItem = [
                        'name'     => '美缝（墙地砖）',
                        'price'    => $seamPrice,
                        'unit'     => '㎡',
                        'qty'      => $sq,
                        'subtotal' => round($sq * $seamPrice, 0),
                        'desc'     => '墙地砖美缝，按该空间贴砖面积计',
                    ];
                    $seamDone[$roomName] = 1;
                }
            }
        }
        // 填缝扣到 0 也照样要出美缝这一行
        if ($qty <= 0 && !$seamItem) continue;

        if (!isset($rooms[$rid])) {
            $rooms[$rid] = ['name' => $roomName, 'cats' => []];
        }
        $cid = $r['cat_id'];
        if (!isset($rooms[$rid]['cats'][$cid])) {
            $rooms[$rid]['cats'][$cid] = ['name' => $r['cat_name'], 'items' => []];
        }
        if ($qty > 0) {
            $rooms[$rid]['cats'][$cid]['items'][] = [
                'name'     => $r['item_name'],
                'price'    => floatval($r['price']),
                'unit'     => $ft,
                'qty'      => $qty,
                'subtotal' => round($qty * $r['price'], 0),
                'desc'     => $r['description'],
            ];
        }
        if ($seamItem) {
            $rooms[$rid]['cats'][$cid]['items'][] = $seamItem;
        }
    }

    // v3 拆改计价：$DEMO_ITEMS 与 $demoIndex 已在默认方案循环前构建（v5 项目级拆除也要用）
    $demoUnpriced = [];
    foreach ($demoByType as $roomName => $parts) {
        if (empty($parts)) continue;
        foreach ($parts as $k => $q) {
            $inames = isset($DEMO_ITEMS[$k]) ? $DEMO_ITEMS[$k] : [];
            $priced = false;
            foreach ($inames as $iname) {
                if (!isset($demoIndex[$roomName][$iname])) continue;
                // 拆除吊顶按间计，房间里记了面积也只收一次
                $qty = $k === 'ceiling'
                    ? (isset($ceilingByType[$roomName]) ? $ceilingByType[$roomName] : 1)
                    : round($q, 1);
                if (mp_put_item($rooms, $roomName, $demoIndex[$roomName][$iname], $qty, ['demo' => 1])) {
                    $priced = true;
                    break;
                }
            }
            if (!$priced) $demoUnpriced[] = $roomName . '·' . $k;
        }
    }

    // 做法替换：木地板/门换新按现价进主材（不参与半包系数），壁布全包按 45 元/㎡ 默认价进主材。
    // 半包不含主材，壁布仍按选样另计。壁布对应的墙面先做耐水腻子基层（44/㎡），这笔人工进施工明细。
    $finishMain = [];
    $finishUnpriced = [];
    $repUnpriced = [];
    if ($finishWood > 0) {
        $fm = mp_price_by_name($rawRows, '地面铺木地板');
        if ($fm) {
            $finishMain[] = [
                'name'  => '地面铺木地板',
                'price' => floatval($fm['price']),
                'unit'  => '㎡',
                'qty'   => round($finishWood, 1),
                'desc'  => $fm['description'],
            ];
        } else {
            $finishUnpriced[] = '木地板';
        }
    }
    if ($finishWallcloth > 0) {
        // 基层必须挂在同类型房间下：壁布按干区墙面（地面×3）先做耐水腻子基层
        $basePriced = true;
        foreach ($finishByType as $roomName => $f) {
            if ($f['wallcloth'] <= 0) continue;
            if (!isset($demoIndex[$roomName]['耐水腻子基层（㎡）'])) { $basePriced = false; continue; }
            mp_put_item($rooms, $roomName, $demoIndex[$roomName]['耐水腻子基层（㎡）'], round($f['wallcloth'] * 3, 1));
        }
        if (!$basePriced) $finishUnpriced[] = '壁布基层';
        // 半包不含主材：壁布仍按选样另计，不能静默消失
        if ($wallclothPrice > 0 && $wallclothWall > 0 && $mode === 'full') {
            $finishMain[] = [
                'name'  => '墙面壁布',
                'price' => $wallclothPrice,
                'unit'  => '㎡',
                'qty'   => $wallclothWall,
                'desc'  => '按墙面计价面积（干区地面×3）',
            ];
        } else {
            $finishUnpriced[] = '墙面壁布';
        }
    }
    foreach ($repByType as $roomName => $reps) {
        foreach ($reps as $rk => $rq) {
            if ($rk === 'cabinet') continue; // 走 700 元/延米
            if ($rk === 'door') {
                $dr = mp_price_by_name($rawRows, '门');
                if ($dr) {
                    $finishMain[] = [
                        'name'  => '门（含安装）',
                        'price' => floatval($dr['price']),
                        'unit'  => '樘',
                        'qty'   => round($rq, 1),
                        'desc'  => $dr['description'],
                    ];
                } else {
                    $repUnpriced[] = $roomName . '·door';
                }
            } elseif ($rk === 'window' && $winPrice > 0) {
                $finishMain[] = [
                    'name'  => '窗（含安装）',
                    'price' => $winPrice,
                    'unit'  => '㎡',
                    'qty'   => round($rq, 1),
                    'desc'  => '按报价前确认的窗单价',
                ];
            } elseif ($rk === 'fixture' && $fixPrice > 0) {
                $finishMain[] = [
                    'name'  => '洁具（含安装）',
                    'price' => $fixPrice,
                    'unit'  => '件',
                    'qty'   => round($rq, 1),
                    'desc'  => '按报价前确认的洁具单价',
                ];
            } else {
                $repUnpriced[] = $roomName . '·' . $rk;
            }
        }
    }

    // 设备：含报价按现场确认的单价计入主材明细，甲供只进清单，
    // 选了含报价却没填单价的进待确认——不能静默按 0 元计入。
    $devAgg = [];
    foreach ($deviceList as $dv) {
        $dMeta = $DEV_META[$dv['k']];
        if ($dv['s'] !== 'b') {
            $supplied[] = [
                'room' => $dv['room'], 'k' => $dv['k'],
                'name' => $dMeta[0], 'unit' => $dMeta[1],
                'qty'  => $dv['qty'],
            ];
            continue;
        }
        if ($dv['price'] <= 0) {
            $repUnpriced[] = $dv['room'] . '·' . $dv['k'];
            continue;
        }
        $dKey = $dv['room'] . '·' . $dv['k'] . '·' . $dv['price'];
        if (!isset($devAgg[$dKey])) $devAgg[$dKey] = $dv;
        else $devAgg[$dKey]['qty'] = round($devAgg[$dKey]['qty'] + $dv['qty'], 1);
    }
    foreach ($devAgg as $dv) {
        $dMeta = $DEV_META[$dv['k']];
        $finishMain[] = [
            'name'  => $dMeta[0] . '（含安装）',
            'price' => $dv['price'],
            'unit'  => $dMeta[1],
            'qty'   => $dv['qty'],
            'desc'  => '按报价前确认的型号单价',
        ];
    }

    // v4 项目级门窗/设备合计：甲供进清单，含报价按卡里单价进主材，
    // 含报价却没填单价的列待确认（不能静默按 0 元计入）。
    if ($useMat && $mode === 'full') {
        $DOOR_META = [
            'wood'  => ['木门', '樘'],
            'alloy' => ['平开门', '樘'],
            'slide' => ['推拉门', '㎡'],
        ];
        foreach ($matDoors as $d) {
            $dm = $DOOR_META[$d['t']];
            if ($d['s'] !== 'b') {
                $supplied[] = [
                    'room' => '全屋', 'k' => 'door_' . $d['t'],
                    'name' => $dm[0], 'unit' => $dm[1], 'qty' => $d['qty'],
                ];
                continue;
            }
            if ($d['price'] <= 0) { $repUnpriced[] = '全屋·' . $dm[0]; continue; }
            $finishMain[] = [
                'name'  => $dm[0] . '（含安装）',
                'price' => $d['price'],
                'unit'  => $dm[1],
                'qty'   => $d['qty'],
                'desc'  => '按报价前确认的门型单价',
            ];
        }
        if ($matWin) {
            if ($matWin['s'] !== 'b') {
                $supplied[] = ['room' => '全屋', 'k' => 'window', 'name' => '窗', 'unit' => '㎡', 'qty' => $matWin['qty']];
            } elseif ($matWin['price'] <= 0) {
                $repUnpriced[] = '全屋·窗';
            } else {
                $finishMain[] = [
                    'name'  => '窗（含安装）',
                    'price' => $matWin['price'],
                    'unit'  => '㎡',
                    'qty'   => $matWin['qty'],
                    'desc'  => '按报价前确认的窗单价',
                ];
            }
        }
        $matDevAgg = [];
        foreach ($matDevices as $dv) {
            $dm = $DEV_META[$dv['k']];
            if ($dv['s'] !== 'b') {
                $supplied[] = [
                    'room' => '全屋', 'k' => $dv['k'],
                    'name' => $dm[0], 'unit' => $dm[1], 'qty' => $dv['qty'],
                ];
                continue;
            }
            if ($dv['price'] <= 0) { $repUnpriced[] = '全屋·' . $dm[0]; continue; }
            $dk = $dv['k'] . '·' . $dv['price'];
            if (!isset($matDevAgg[$dk])) $matDevAgg[$dk] = $dv;
            else $matDevAgg[$dk]['qty'] = round($matDevAgg[$dk]['qty'] + $dv['qty'], 1);
        }
        foreach ($matDevAgg as $dv) {
            $dm = $DEV_META[$dv['k']];
            $finishMain[] = [
                'name'  => $dm[0] . '（含安装）',
                'price' => $dv['price'],
                'unit'  => $dm[1],
                'qty'   => $dv['qty'],
                'desc'  => '按报价前确认的型号单价',
            ];
        }
    }

    // 甲供清单按「空间+项目」合并，报价页一行一项
    if (count($supplied) > 1) {
        $supAgg = [];
        foreach ($supplied as $s) {
            $sk = $s['room'] . '·' . $s['k'];
            if (!isset($supAgg[$sk])) {
                $supAgg[$sk] = $s;
            } else {
                $supAgg[$sk]['qty'] = round($supAgg[$sk]['qty'] + $s['qty'], 1);
            }
        }
        $supplied = array_values($supAgg);
    }

    // 水电改造：v7 起按户起步价（默认 2500 含 10 点，超出按强电→弱电→水路单价加收），
    // 0 点仍按户包干；v6 及以前保持纯点位计价，老客户端金额不变。
    $we = !empty($body['water_electric']);
    if ($we) {
        $weCfg = mp_water_electric($cfg);
        $weItems = [];
        if ($ver >= 7) {
            $wsIn = isset($body['water_start']) && is_array($body['water_start']) ? $body['water_start'] : [];
            $startPrice = isset($wsIn['price']) ? floatval($wsIn['price']) : $weCfg['price'];
            if ($startPrice <= 0) $startPrice = $weCfg['price'];
            if ($startPrice > 20000) $startPrice = 20000;
            $startPoints = isset($wsIn['points']) ? intval($wsIn['points']) : (isset($weCfg['points']) ? intval($weCfg['points']) : 10);
            if ($startPoints < 0) $startPoints = 0;
            if ($startPoints > 200) $startPoints = 200;

            $WMETA = ['strong' => '强电点位', 'weak' => '弱电点位', 'pipe' => '水路点位'];
            $by = [];
            $usedPoints = 0;
            foreach ($WMETA as $wk => $wn) {
                $by[$wk] = ['qty' => 0, 'price' => 0];
            }
            foreach ($matWater as $w) {
                if (!isset($by[$w['k']])) continue;
                $by[$w['k']]['qty'] += $w['qty'];
                if ($w['price'] > 0) $by[$w['k']]['price'] = $w['price'];
                $usedPoints += $w['qty'];
            }
            if ($usedPoints > 0) {
                if ($startPrice > 0) {
                    $weItems[] = [
                        'name'     => '起步价（含' . $startPoints . '点）',
                        'price'    => $startPrice,
                        'unit'     => '项',
                        'qty'      => 1,
                        'subtotal' => round($startPrice, 0),
                        'desc'     => $usedPoints > $startPoints ? '超出部分按点位单价另计' : '本户合计' . $usedPoints . '点',
                    ];
                }
                $includedLeft = $startPoints;
                $extraAmount = 0;
                $extraDesc = [];
                foreach ($WMETA as $wk => $wn) {
                    $c = $by[$wk];
                    if ($c['qty'] <= 0) continue;
                    $included = min($c['qty'], $includedLeft);
                    $includedLeft -= $included;
                    $ex = $c['qty'] - $included;
                    if ($ex <= 0) continue;
                    if ($c['price'] <= 0) {
                        $repUnpriced[] = '水电·' . $wn;
                        $extraDesc[] = $wn . ' ' . $ex . '点（单价待确认）';
                        continue;
                    }
                    $extraAmount += round($ex * $c['price'], 0);
                    $extraDesc[] = $wn . ' ' . $ex . '点×' . $c['price'];
                }
                if ($extraAmount > 0) {
                    $weItems[] = [
                        'name'     => '超出点位',
                        'price'    => $extraAmount,
                        'unit'     => '项',
                        'qty'      => 1,
                        'subtotal' => $extraAmount,
                        'desc'     => implode('、', $extraDesc),
                    ];
                }
            } elseif ($startPrice > 0) {
                $weItems[] = [
                    'name'     => $weCfg['name'],
                    'price'    => $startPrice,
                    'unit'     => '单项',
                    'qty'      => 1,
                    'subtotal' => round($startPrice, 0),
                    'desc'     => $weCfg['desc'],
                ];
            }
        } else {
            foreach ($matWater as $w) {
                if ($w['price'] <= 0) { $repUnpriced[] = '水电·' . $w['name']; continue; }
                $weItems[] = [
                    'name'     => $w['name'],
                    'price'    => $w['price'],
                    'unit'     => '点',
                    'qty'      => $w['qty'],
                    'subtotal' => round($w['qty'] * $w['price'], 0),
                    'desc'     => '按报价前确认点位计价',
                ];
            }
            if (!$weItems) {
                $weAmt = round($weCfg['price'], 0);
                if ($weAmt > 0) {
                    $weItems[] = [
                        'name'     => $weCfg['name'],
                        'price'    => $weCfg['price'],
                        'unit'     => '单项',
                        'qty'      => 1,
                        'subtotal' => $weAmt,
                        'desc'     => $weCfg['desc'],
                    ];
                }
            }
        }
        if ($weItems) {
            // 不能假定「其他」就是 room_id 9：按名称找，找不到再追加一个独立房间
            $otherKey = null;
            foreach ($rooms as $k => $rr) {
                if (isset($rr['name']) && $rr['name'] === '其他') { $otherKey = $k; break; }
            }
            if ($otherKey === null) {
                $otherKey = 'other';
                $rooms[$otherKey] = ['name' => '其他', 'cats' => []];
            }
            $rooms[$otherKey]['cats']['water_electric'] = ['name' => '水电改造', 'items' => $weItems];
        }
    }

    // 半包 = 默认方案项合计 × 旧房上浮 × 管理费 × 档次
    $halfRaw = 0;
    $roomList = [];
    foreach ($rooms as $r) {
        $roomHalf = 0;
        $catList = [];
        foreach ($r['cats'] as $c) {
            $catHalf = 0;
            foreach ($c['items'] as $item) {
                // 现场记录的拆除项即使名字撞上主材清单（如地面木地板拆除）也要计入
                if (empty($item['demo']) && in_array($item['name'], $MAIN_MATERIAL, true)) continue;
                $catHalf += $item['subtotal'];
            }
            $catList[] = ['name' => $c['name'], 'total' => $catHalf, 'items' => $c['items']];
            $roomHalf += $catHalf;
        }
        $roomList[] = ['name' => $r['name'], 'total' => $roomHalf, 'categories' => $catList];
        $halfRaw += $roomHalf;
    }
    $halfTotal = $halfRaw;
    if ($old) $halfTotal = round($halfTotal * $OLD_SURCHARGE);
    $halfTotal = round($halfTotal * $MGMT_FEE);
    $halfTotal = round($halfTotal * $GRADE_FACTOR[$grade]);

    // 主材明细只在全包下发；不参加旧房/管理费/档次系数，避免把主材二次加价
    $mainItems = [];
    $mainTotal = 0;
    if ($mode === 'full') {
        foreach (mp_main_material_plan($cfg) as $p) {
            // v5：报价页未选中的主材不计入
            if (isset($p['name']) && in_array($p['name'], $mainExclude, true)) continue;
            // v8：美缝已改为砖缝处理里的施工项，只在施工明细里出现
            if ($ver >= 8 && isset($p['name']) && $p['name'] === '美缝') continue;
            // 报价前填了开关面板的点位与单价：用实际数量替换默认的整套计价
            if ($switchCount > 0 && isset($p['name']) && $p['name'] === '开关插座') continue;
            $basis = isset($p['basis']) ? $p['basis'] : 'lump';
            if ($basis === 'wet_tile') {
                // 「不动」的地面/墙面不再计墙地砖；阳台改乳胶漆的墙面也不贴砖
                $q = $sumWetFloor + $sumWetWall - $skipWetFloor - $skipWetWall - $finishPaintWall;
            } elseif ($basis === 'dry_floor') {
                // 铺了木地板或地面不动的面积不再计客卧餐地砖
                $q = $sumDryFloor - $finishWood - $skipDryFloor;
            } elseif ($basis === 'tile_total') {
                // v7 及以前美缝按全屋贴砖面积；v8 已移到砖缝处理施工项，这里不再出主材行
                $q = $ver >= 8
                    ? 0
                    : $sumWetFloor + $sumWetWall + $sumDryFloor - $finishWood
                        - $skipWetFloor - $skipWetWall - $skipDryFloor;
            } else {
                $q = 1;
            }
            $q = round($q, 1);
            if ($q <= 0) continue;
            $price = isset($p['price']) ? floatval($p['price']) : 0;
            $amt = round($q * $price, 0);
            if ($amt <= 0) continue;
            $mainItems[] = [
                'name'     => isset($p['name']) ? (string)$p['name'] : '主材',
                'price'    => $price,
                'unit'     => isset($p['unit']) ? (string)$p['unit'] : '㎡',
                'qty'      => $q,
                'subtotal' => $amt,
                'desc'     => isset($p['desc']) ? (string)$p['desc'] : '',
            ];
            $mainTotal += $amt;
        }
        // 开关面板按报价前确认的点位×单价计入；品牌只做说明，不参与单价。
        // 主材自选里剔了开关插座，这条替换行也不能出，否则「不含」勾了照样收钱。
        if ($switchCount > 0 && $switchPrice > 0 && !in_array('开关插座', $mainExclude, true)) {
            $swAmt = round($switchCount * $switchPrice, 0);
            if ($swAmt > 0) {
                $mainItems[] = [
                    'name'     => $switchBrand !== '' ? '开关面板（' . $switchBrand . '）' : '开关面板',
                    'price'    => $switchPrice,
                    'unit'     => '个',
                    'qty'      => $switchCount,
                    'subtotal' => $swAmt,
                    'desc'     => '按报价前确认的点位与单价',
                ];
                $mainTotal += $swAmt;
            }
        }
    }

    // 半包只含人工与辅材：做法/更换/橱柜即使量房录了「含报价」也不进报价
    if ($mode === 'full') {
        // 做法与更换项：选了「含报价」就按现价计入，不乘旧房/管理费/档次
        foreach ($finishMain as $m) {
            $amt = round($m['qty'] * $m['price'], 0);
            if ($amt <= 0) continue;
            $mainItems[] = [
                'name'     => $m['name'],
                'price'    => $m['price'],
                'unit'     => $m['unit'],
                'qty'      => $m['qty'],
                'subtotal' => $amt,
                'desc'     => $m['desc'],
            ];
            $mainTotal += $amt;
        }

        // 新做橱柜：量房录了延米才计入，单价 700 元/米（quote_config.cabinet_price 可覆盖）
        $cabPriced = false;
        if ($ver >= 3 && $cabinetLen > 0) {
            $cabPrice = isset($cfg['cabinet_price']) ? floatval($cfg['cabinet_price']) : 700;
            $cabAmt = round($cabinetLen * $cabPrice, 0);
            if ($cabPrice > 0 && $cabAmt > 0) {
                $mainItems[] = [
                    'name'     => '橱柜（新做）',
                    'price'    => $cabPrice,
                    'unit'     => '米',
                    'qty'      => round($cabinetLen, 1),
                    'subtotal' => $cabAmt,
                    'desc'     => '按实际延米计价，含柜体与门板',
                ];
                $mainTotal += $cabAmt;
                $cabPriced = true;
            }
        }
        if ($ver >= 3 && $cabinetLen > 0 && !$cabPriced) {
            $repUnpriced[] = '橱柜（定做）';
        }
    }

    $total = $halfTotal + $mainTotal;

    mp_json([
        'ok'            => 1,
        'calc_ver'      => $ver >= 9 ? 9 : ($ver >= 8 ? 8 : ($ver >= 7 ? 7 : ($ver >= 6 ? 6 : ($ver >= 5 ? 5 : ($ver >= 4 ? 4 : ($ver >= 3 ? 3 : 2)))))),
        'area'          => $area,
        'area_mode'     => $perRoom ? 'rooms' : $areaMode,
        'old'           => $old,
        'mode'          => $mode,
        'grade'         => $grade,
        'total'         => $total,
        'half_total'    => $halfTotal,
        'main_total'    => $mainTotal,
        'main_items'    => $mainItems,
        'cabinet_len'   => round($cabinetLen, 1),
        'demo_unpriced' => $demoUnpriced,
        'rep_unpriced'  => $repUnpriced,
        'finish_unpriced' => $finishUnpriced,
        'supplied'      => $supplied,
        'water_electric' => $we ? 1 : 0,
        'measure'       => [
            'wet_floor' => round($sumWetFloor, 1),
            'wet_wall'  => round($sumWetWall, 1),
            'dry_floor' => round($sumDryFloor, 1),
        ],
        'rooms'         => $roomList,
        'price_version' => MP_PRICE_VERSION,
        'note'          => '理论参考价，实际以现场量房为准',
    ]);
}

function mp_calc_quote_v2(PDO $pdo, $body, $companyId = 'default')
{
    $area = isset($body['area']) ? floatval($body['area']) : 0;
    $old  = isset($body['old']) ? intval($body['old']) : 0;
    $mode = isset($body['mode']) ? trim((string)$body['mode']) : 'full';   // full=全包 / half=半包
    $grade = isset($body['grade']) ? trim((string)$body['grade']) : 'mid'; // eco / mid / lux
    if (!in_array($mode, ['full', 'half'], true)) $mode = 'full';
    if (!in_array($grade, ['eco', 'mid', 'lux'], true)) $grade = 'mid';

    // 量房实测分空间面积（套内）。传了就按实测面积算，不再按固定占比拆建面。
    // k=厨房 b=卫生间 l=客卧餐 bal=阳台；合计太小视为没填，回退建面口径。
    $detail = null;
    if (isset($body['detail']) && is_array($body['detail'])) {
        $d = $body['detail'];
        $k   = isset($d['k'])   ? max(0, floatval($d['k']))   : 0;
        $b   = isset($d['b'])   ? max(0, floatval($d['b']))   : 0;
        $l   = isset($d['l'])   ? max(0, floatval($d['l']))   : 0;
        $bal = isset($d['bal']) ? max(0, floatval($d['bal'])) : 0;
        $inner = $k + $b + $l + $bal;
        if ($inner >= 16 && $inner <= 1600) {
            $detail = ['k' => $k, 'b' => $b, 'l' => $l, 'bal' => $bal, 'inner' => round($inner, 1)];
            // 与客户端 INNER_TO_BUILD 一致：套内 ×1.25 = 建面，用于校验与面积型分项兜底
            $area = round($inner * 1.25);
        }
    }
    if ($area < 20 || $area > 2000) {
        mp_json(['ok' => 0, 'msg' => 'area out of range'], 400);
    }

    // 从配置表读取可调参数，缺失时用代码默认值（向后兼容）
    $cfg = mp_quote_config($pdo, $companyId);

    // 档次系数（以中档为基准 1.0；经济 0.85，高端 1.25）
    $GRADE_FACTOR = isset($cfg['grade_factor']) && is_array($cfg['grade_factor'])
        ? $cfg['grade_factor']
        : ['eco' => 0.85, 'mid' => 1.0, 'lux' => 1.25];
    $FULL_RATIO = isset($cfg['full_ratio']) ? floatval($cfg['full_ratio']) : 1.6;
    $OLD_SURCHARGE = isset($cfg['old_surcharge']) ? floatval($cfg['old_surcharge']) : 1.1;
    $MGMT_FEE = isset($cfg['mgmt_fee']) ? floatval($cfg['mgmt_fee']) : 1.05;

    $ROOM_FACTOR = isset($cfg['room_factor']) && is_array($cfg['room_factor'])
        ? $cfg['room_factor']
        : [3 => 0.08, 4 => 0.06, 5 => 0.05, 6 => 0.25, 7 => 0.30, 8 => 0.10, 9 => 0.16];

    $DEFAULT_KEEP = mp_default_keep($cfg);
    $MAIN_MATERIAL = mp_main_material($cfg);

    $rawRows = mp_price_rows($pdo, $companyId);

    // 实测模式：厨房/卫生间/阳台直接取实测面积；客厅/卧室/餐厅按配置占比分摊客卧面积。
    $livingShare = [];
    $livingSum = 0;
    if ($detail) {
        $livingNames = ['客厅', '卧室', '餐厅'];
        foreach ($rawRows as $r) {
            if (in_array($r['room_name'], $livingNames, true) && isset($ROOM_FACTOR[$r['room_id']])) {
                $livingShare[$r['room_name']] = floatval($ROOM_FACTOR[$r['room_id']]);
            }
        }
        $livingSum = array_sum($livingShare);
    }

    $rooms = [];
    foreach ($rawRows as $r) {
        $rid = $r['room_id'];
        $roomName = $r['room_name'];
        $keep = isset($DEFAULT_KEEP[$roomName]) ? $DEFAULT_KEEP[$roomName] : [];
        if (!in_array($r['item_name'], $keep, true)) {
            continue; // 只保留默认方案项，互斥项不再重复累加
        }
        if (!isset($rooms[$rid])) {
            $rooms[$rid] = ['name' => $roomName, 'cats' => []];
        }
        $cid = $r['cat_id'];
        if (!isset($rooms[$rid]['cats'][$cid])) {
            $rooms[$rid]['cats'][$cid] = ['name' => $r['cat_name'], 'items' => []];
        }
        $fallbackArea = isset($ROOM_FACTOR[$rid]) ? $area * $ROOM_FACTOR[$rid] : $area / 7;
        $roomArea = $fallbackArea;
        if ($detail) {
            if ($roomName === '厨房') {
                $roomArea = $detail['k'];
            } elseif ($roomName === '卫生间') {
                $roomArea = $detail['b'];
            } elseif ($roomName === '阳台') {
                $roomArea = $detail['bal'];
            } elseif (isset($livingShare[$roomName]) && $livingSum > 0) {
                $roomArea = $detail['l'] * $livingShare[$roomName] / $livingSum;
            }
            // 该项没量到（0）时回退占比法，避免整间归零
            if ($roomArea <= 0) {
                $roomArea = $fallbackArea;
            }
        }
        $qty = mp_qty_new($r['item_name'], $r['factor_type'], $roomArea);
        $subtotal = round($qty * $r['price'], 0);
        $rooms[$rid]['cats'][$cid]['items'][] = [
            'name'     => $r['item_name'],
            'price'    => floatval($r['price']),
            'unit'     => $r['factor_type'],
            'qty'      => $qty,
            'subtotal' => $subtotal,
            'desc'     => $r['description'],
        ];
    }

    // 汇总：先算"半包基准"（剔除主材），全包 = 半包 × 1.6
    $halfTotal = 0;
    $roomList = [];
    foreach ($rooms as $r) {
        $roomHalf = 0;
        $catList = [];
        foreach ($r['cats'] as $c) {
            $catHalf = 0;
            foreach ($c['items'] as $item) {
                $isMain = in_array($item['name'], $MAIN_MATERIAL, true);
                if (!$isMain) $catHalf += $item['subtotal'];
            }
            $catList[] = ['name' => $c['name'], 'total' => $catHalf, 'items' => $c['items']];
            $roomHalf += $catHalf;
        }
        $roomList[] = ['name' => $r['name'], 'total' => $roomHalf, 'categories' => $catList];
        $halfTotal += $roomHalf;
    }
    if ($old) {
        $halfTotal = round($halfTotal * $OLD_SURCHARGE); // 旧房拆改上浮
    }
    $halfTotal = round($halfTotal * $MGMT_FEE);    // 管理费
    $halfTotal = round($halfTotal * $GRADE_FACTOR[$grade]); // 档次

    $total = $mode === 'full' ? round($halfTotal * $FULL_RATIO) : $halfTotal;

    mp_json([
        'ok'           => 1,
        'area'         => $area,
        'area_mode'    => $detail ? 'detail' : 'build',
        'detail'       => $detail,
        'old'          => $old,
        'mode'         => $mode,
        'grade'        => $grade,
        'total'        => $total,
        'half_total'   => $halfTotal,
        'rooms'        => $roomList,
        'price_version' => MP_PRICE_VERSION,
        'note'         => '理论参考价，实际以现场量房为准',
    ]);
}

function ensure_share_revocations(PDO $pdo)
{
    static $done = false;
    if ($done) return;
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS share_revocations (
           account_type VARCHAR(16) NOT NULL,
           account VARCHAR(64) NOT NULL,
           pid VARCHAR(64) NOT NULL,
           revoked_at BIGINT NOT NULL,
           PRIMARY KEY (account_type, account, pid)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
    $done = true;
}

// 业主对分享方案的表态（确认报价 / 提出疑问）。
// 业主是免登录提交的，所以只能凭分享令牌写入，落点是令牌里的 openid + pid。
// 表在这里自动建，避免上线时还要手动跑一次迁移。
function ensure_share_feedback(PDO $pdo)
{
    static $done = false;
    if ($done) return;
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS share_feedback (
           id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
           openid VARCHAR(64) NOT NULL,
           pid VARCHAR(64) NOT NULL,
           kind VARCHAR(16) NOT NULL,
           text VARCHAR(600) NOT NULL DEFAULT \'\',
           created_at INT UNSIGNED NOT NULL,
           read_at INT UNSIGNED NOT NULL DEFAULT 0,
           PRIMARY KEY (id),
           KEY idx_owner_pid (openid, pid, id),
           KEY idx_owner_read (openid, read_at)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
    $done = true;
}

function require_auth(array $conf, array $body)
{
    $auth = mp_verify_token($conf, mp_request_token($body));
    if (!$auth) {
        mp_json(['ok' => 0, 'msg' => 'unauthorized'], 401);
    }
    return $auth;
}

// 业主分享只返回进度相关字段：不含电话、坐标、量房照片、报价明细与材料价格。
function owner_share_project(array $p, $pid)
{
    $out = ['pid' => $pid, 'shared' => 1];
    foreach (['name', 'addr', 'date', 'time', 'layout', 'sumFloor', 'sumWall', 'brandLevel', 'updatedAt'] as $k) {
        if (isset($p[$k])) $out[$k] = $p[$k];
    }

    // 服务方信息：业主本机没有 company-config，只能读师傅随项目保存的公司快照，
    // 否则业主端的「服务方」卡片没有品牌和电话，联系师傅按钮也拨不出去。
    if (!empty($p['company']) && is_array($p['company'])) {
        $comp = [];
        foreach (['brand', 'company', 'phone', 'slogan', 'city'] as $k) {
            if (isset($p['company'][$k]) && is_scalar($p['company'][$k])) {
                $comp[$k] = (string)$p['company'][$k];
            }
        }
        if ($comp) $out['company'] = $comp;
    }

    $out['rooms'] = [];
    foreach (($p['rooms'] ?? []) as $r) {
        if (!is_array($r)) continue;
        $out['rooms'][] = [
            'name'      => isset($r['name']) ? $r['name'] : '房间',
            'floorArea' => isset($r['floorArea']) ? $r['floorArea'] : '',
            'wallArea'  => isset($r['wallArea']) ? $r['wallArea'] : '',
        ];
    }

    if (!empty($p['quote']) && is_array($p['quote'])) {
        $q = $p['quote'];
        $out['quote'] = [];
        foreach (['summary', 'mode', 'mainRange', 'fullRange', 'halfRange', 'duration', 'quoteAt'] as $k) {
            if (isset($q[$k])) $out['quote'][$k] = $q[$k];
        }
    }

    if (!empty($p['material']) && is_array($p['material'])) {
        $m = $p['material'];
        $groups = [];
        foreach ((isset($m['groups']) && is_array($m['groups']) ? $m['groups'] : []) as $g) {
            if (!is_array($g)) continue;
            $items = [];
            foreach ((isset($g['items']) && is_array($g['items']) ? $g['items'] : []) as $it) {
                if (!is_array($it)) continue;
                $items[] = [
                    'name' => isset($it['name']) ? $it['name'] : '',
                    'num'  => isset($it['num']) ? $it['num'] : '',
                    'unit' => isset($it['unit']) ? $it['unit'] : '',
                    'note' => isset($it['note']) ? $it['note'] : '',
                ];
            }
            if ($items) $groups[] = ['title' => isset($g['title']) ? $g['title'] : '材料', 'items' => $items];
        }
        $out['material'] = [
            'summary' => isset($m['summary']) ? $m['summary'] : '',
            'groups'  => $groups,
            'matAt'   => isset($m['matAt']) ? $m['matAt'] : '',
        ];
    }

    $out['construction'] = [];
    foreach ((isset($p['construction']) && is_array($p['construction']) ? $p['construction'] : []) as $k => $arr) {
        if (!is_string($k) || !preg_match('/^[A-Za-z0-9_-]{1,32}$/', $k) || !is_array($arr)) continue;
        $clean = [];
        foreach ($arr as $url) {
            if (is_string($url) && preg_match('#^https://app\.mqs\.net/uploads/[A-Za-z0-9/_.-]+$#', $url)) {
                $clean[] = $url;
            }
        }
        if ($clean) $out['construction'][$k] = $clean;
    }

    // 分享页只展示拍摄时间与来源，不返回坐标等敏感字段
    if (!empty($p['constructionMeta']) && is_array($p['constructionMeta'])) {
        $metaOut = [];
        foreach ($p['constructionMeta'] as $k => $map) {
            if (!is_string($k) || !is_array($map) || empty($out['construction'][$k])) continue;
            foreach ($out['construction'][$k] as $url) {
                if (!isset($map[$url]) || !is_array($map[$url])) continue;
                $m = $map[$url];
                $metaOut[$k][$url] = [
                    'at'      => isset($m['at']) ? (int)$m['at'] : 0,
                    'atText'  => isset($m['atText']) ? (string)$m['atText'] : '',
                    'source'  => isset($m['source']) ? (string)$m['source'] : '',
                ];
            }
        }
        if ($metaOut) $out['constructionMeta'] = $metaOut;
    }

    // 节点完成状态：业主端进度按节点算，没有这份数据只能退回「有照片即完成」，
    // 会出现师傅只标了 3 个节点、业主看到 6 个全绿的错位。
    if (!empty($p['constructionState']) && is_array($p['constructionState'])) {
        $stateOut = [];
        foreach ($p['constructionState'] as $k => $v) {
            if (!is_string($k) || !preg_match('/^[A-Za-z0-9_-]{1,32}$/', $k) || !is_array($v)) continue;
            $stateOut[$k] = [
                'done' => !empty($v['done']),
                'at'   => isset($v['at']) ? (int)$v['at'] : 0,
            ];
        }
        if ($stateOut) $out['constructionState'] = $stateOut;
    }
    return $out;
}

function ensureClient(PDO $pdo, $clientId, $openid)
{
    $stmt = $pdo->prepare(
        'INSERT INTO users (client_id, account_type, account, openid, role, created_at)
         VALUES (:cid, \'openid\', :acc, :oid, \'company\', NOW())
         ON DUPLICATE KEY UPDATE
           account_type = VALUES(account_type),
           account = VALUES(account),
           openid = VALUES(openid)'
    );
    $stmt->execute([':cid' => $clientId, ':acc' => $openid, ':oid' => $openid]);
}

function code2session(array $conf, $code)
{
    if (empty($conf['wx_appid']) || empty($conf['wx_secret'])) {
        return ['errmsg' => 'wechat credentials missing'];
    }
    $url = 'https://api.weixin.qq.com/sns/jscode2session?' . http_build_query([
        'appid'      => $conf['wx_appid'],
        'secret'     => $conf['wx_secret'],
        'js_code'    => $code,
        'grant_type' => 'authorization_code',
    ]);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => 10,
        CURLOPT_SSL_VERIFYPEER => true,
    ]);
    $resp = curl_exec($ch);
    $err  = curl_error($ch);
    curl_close($ch);
    if ($resp === false) {
        return ['errmsg' => 'curl: ' . $err];
    }
    $json = json_decode($resp, true);
    return is_array($json) ? $json : ['errmsg' => 'bad response'];
}
