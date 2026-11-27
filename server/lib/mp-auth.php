<?php
// 小程序同步令牌：HMAC-SHA256 无状态签名，默认有效期 30 天。
// 令牌内容不含任何秘密，密钥只用于防伪造。
//
// 密钥选择（重要）：
//   登录令牌与分享令牌各用一把，其中一把泄露不会波及另一条链路。
//
//   轮换方式（2026-10-27 改为多密钥并存，不再一刀切）：
//     1) 生成新密钥写进 mp_token_secret；
//     2) 把刚退休的那把写进 mp_token_secret_prev；
//     3) 等旧令牌自然过期（登录 30 天 / 分享 7 天）后删掉 prev。
//   验证时会依次尝试所有密钥，所以轮换期间已发出的链接不会失效。
//   没配专用密钥时回退到 wx_secret，保证旧部署不会因为升级而全部掉线。

function mp_token_keys(array $conf)
{
    $keys = [];
    if (!empty($conf['mp_token_secret'])) {
        $keys[] = $conf['mp_token_secret'];
    }
    if (!empty($conf['mp_token_secret_prev'])) {
        $keys[] = $conf['mp_token_secret_prev'];
    }
    // 回退到 wx_secret：没配专用密钥、或还在轮换过渡期。
    // 等旧令牌全部自然过期后，配 'wx_secret_fallback' => false 即可彻底摘掉。
    if (!array_key_exists('wx_secret_fallback', $conf) || $conf['wx_secret_fallback'] !== false) {
        if (!empty($conf['wx_secret'])) {
            $keys[] = $conf['wx_secret'];
        }
    }
    return $keys;
}

function mp_token_key(array $conf)
{
    $keys = mp_token_keys($conf);
    // 签发永远用最新的那把
    return $keys ? $keys[0] : '';
}

function mp_share_keys(array $conf)
{
    $keys = [];
    if (!empty($conf['mp_share_secret'])) {
        $keys[] = $conf['mp_share_secret'];
    }
    if (!empty($conf['mp_share_secret_prev'])) {
        $keys[] = $conf['mp_share_secret_prev'];
    }
    return array_merge($keys, mp_token_keys($conf));
}

function mp_share_key(array $conf)
{
    $keys = mp_share_keys($conf);
    return $keys ? $keys[0] : '';
}

// 依次尝试每把密钥，任一命中即通过
function mp_sign_match($part, $sig, array $keys)
{
    foreach ($keys as $k) {
        if ($k === '' || $k === null) {
            continue;
        }
        $expect = mp_b64url_encode(hash_hmac('sha256', $part, $k, true));
        if (hash_equals($expect, $sig)) {
            return true;
        }
    }
    return false;
}

function mp_b64url_encode($s)
{
    return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
}

function mp_b64url_decode($s)
{
    return base64_decode(strtr($s, '-_', '+/'));
}

function mp_issue_token(array $conf, $clientId, $openid, $ttl = 2592000)
{
    $payload = json_encode([
        'cid' => (string)$clientId,
        'oid' => (string)$openid,
        'exp' => time() + (int)$ttl,
    ], JSON_UNESCAPED_SLASHES);
    $part = mp_b64url_encode($payload);
    $sig  = mp_b64url_encode(hash_hmac('sha256', $part, mp_token_key($conf), true));
    return $part . '.' . $sig;
}

function mp_verify_token(array $conf, $token)
{
    if (!is_string($token) || $token === '' || substr_count($token, '.') !== 1) {
        return null;
    }
    list($part, $sig) = explode('.', $token, 2);
    if (!mp_sign_match($part, $sig, mp_token_keys($conf))) {
        return null;
    }
    $payload = json_decode(mp_b64url_decode($part), true);
    if (!is_array($payload) || empty($payload['cid']) || empty($payload['oid'])) {
        return null;
    }
    // 分享令牌只读：不能被当作登录令牌使用。
    if (isset($payload['kind'])) {
        return null;
    }
    if (empty($payload['exp']) || (int)$payload['exp'] < time()) {
        return null;
    }
    return $payload;
}

// 工地分享：90 天有效的只读令牌，绑定单个 pid 与创建者 openid。
// 装修工期常见 45~60 天，7 天链接撑不到竣工。
// iat 用于吊销：签发时间不晚于撤销时间的链接一律失效。
function mp_issue_share(array $conf, $clientId, $openid, $pid, $ttl = 7776000)
{
    $payload = json_encode([
        'cid'  => (string)$clientId,
        'oid'  => (string)$openid,
        'pid'  => (string)$pid,
        'kind' => 'share',
        'iat'  => (int)round(microtime(true) * 1000),
        'exp'  => time() + (int)$ttl,
    ], JSON_UNESCAPED_SLASHES);
    $part = mp_b64url_encode($payload);
    $sig  = mp_b64url_encode(hash_hmac('sha256', $part, mp_share_key($conf), true));
    return $part . '.' . $sig;
}

function mp_verify_share(array $conf, $token)
{
    if (!is_string($token) || $token === '' || substr_count($token, '.') !== 1) {
        return null;
    }
    list($part, $sig) = explode('.', $token, 2);
    if (!mp_sign_match($part, $sig, mp_share_keys($conf))) {
        return null;
    }
    $payload = json_decode(mp_b64url_decode($part), true);
    if (!is_array($payload) || empty($payload['oid']) || empty($payload['pid'])) {
        return null;
    }
    if (!isset($payload['kind']) || $payload['kind'] !== 'share') {
        return null;
    }
    if (empty($payload['exp']) || (int)$payload['exp'] < time()) {
        return null;
    }
    return $payload;
}

function mp_request_token(array $body)
{
    if (isset($body['token']) && is_string($body['token'])) {
        return trim($body['token']);
    }
    $header = isset($_SERVER['HTTP_X_MP_TOKEN']) ? $_SERVER['HTTP_X_MP_TOKEN'] : '';
    return is_string($header) ? trim($header) : '';
}

function mp_json($data, $status = 200)
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
