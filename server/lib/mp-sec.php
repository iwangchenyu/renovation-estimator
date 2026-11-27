<?php
/**
 * 微信内容安全：msg_sec_check（文本）/ img_sec_check（图片）
 *
 * 设计原则（很重要）：
 *   只在微信明确判定违规（errcode 87014）时才拦截；
 *   接口未开通 / 超时 / 网络错误 / access_token 取不到，一律「放行 + 记日志」（fail-open）。
 *   目的是不因为一个外部接口抖动，把用户正常的照片上传和云端同步全部搞挂。
 *
 * 关闭方式：在 private/config.php 加 'sec_disabled' => true
 */

if (!function_exists('mp_sec_enabled')) {

    function mp_sec_enabled(array $conf)
    {
        return !empty($conf['wx_appid'])
            && !empty($conf['wx_secret'])
            && empty($conf['sec_disabled']);
    }

    /**
     * 通用 HTTP：优先 curl，退回 file_get_contents。
     * 返回原始响应字符串，失败返回 null。
     */
    function mp_sec_http($url, $body = null, $method = 'POST', $timeout = 6, $headers = [])
    {
        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            $opts = [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_CONNECTTIMEOUT => 3,
                CURLOPT_TIMEOUT        => $timeout,
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_SSL_VERIFYHOST => 2,
            ];
            if ($method === 'POST') {
                $opts[CURLOPT_POST]       = true;
                $opts[CURLOPT_POSTFIELDS] = (string)$body;
            }
            if ($headers) {
                $opts[CURLOPT_HTTPHEADER] = $headers;
            }
            curl_setopt_array($ch, $opts);
            $raw = curl_exec($ch);
            $err = curl_error($ch);
            curl_close($ch);
            if ($raw === false) {
                error_log('mp sec http error: ' . $err);
                return null;
            }
            return (string)$raw;
        }

        $ctx = stream_context_create([
            'http' => [
                'method'        => $method,
                'timeout'       => $timeout,
                'ignore_errors' => true,
                'header'        => $headers ? implode("\r\n", $headers) : '',
                'content'       => $method === 'POST' ? (string)$body : null,
            ],
            'ssl' => ['verify_peer' => true, 'verify_peer_name' => true],
        ]);
        $raw = @file_get_contents($url, false, $ctx);
        return $raw === false ? null : (string)$raw;
    }

    /**
     * 取 access_token，文件缓存到系统临时目录，提前 120 秒过期。
     */
    function mp_access_token(array $conf)
    {
        static $cache = null;
        if ($cache !== null) {
            return $cache;
        }
        $file = sys_get_temp_dir() . '/mp-atoken-' . md5((string)$conf['wx_appid']) . '.json';
        if (is_file($file)) {
            $j = @json_decode((string)@file_get_contents($file), true);
            if (is_array($j) && !empty($j['token']) && !empty($j['expire']) && $j['expire'] > time() + 120) {
                return $cache = (string)$j['token'];
            }
        }

        $url = 'https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential'
            . '&appid=' . rawurlencode((string)$conf['wx_appid'])
            . '&secret=' . rawurlencode((string)$conf['wx_secret']);
        $raw = mp_sec_http($url, null, 'GET', 6);
        if ($raw === null) {
            return null;
        }
        $j = json_decode($raw, true);
        if (!is_array($j) || empty($j['access_token'])) {
            error_log('mp sec: access_token failed: ' . substr($raw, 0, 200));
            return null;
        }
        $data = [
            'token'  => (string)$j['access_token'],
            'expire' => time() + (int)(isset($j['expires_in']) ? $j['expires_in'] : 7200),
        ];
        @file_put_contents($file, json_encode($data), LOCK_EX);
        return $cache = $data['token'];
    }

    /**
     * 文本安全检测。
     * @return array ['checked'=>bool, 'risky'=>bool, 'err'=>string]
     */
    function mp_msg_sec_check(array $conf, $text, $openid = '')
    {
        $text = trim((string)$text);
        if ($text === '' || !mp_sec_enabled($conf)) {
            return ['checked' => false, 'risky' => false, 'err' => ''];
        }
        // 接口单次上限 2500 字
        if (function_exists('mb_substr')) {
            $text = mb_substr($text, 0, 2400, 'UTF-8');
        } else {
            $text = substr($text, 0, 2400);
        }

        $token = mp_access_token($conf);
        if (!$token) {
            return ['checked' => false, 'risky' => false, 'err' => 'no token'];
        }

        $payload = ['content' => $text, 'version' => 2, 'scene' => 2];
        if ($openid !== '') {
            $payload['openid'] = (string)$openid;
        }
        $url = 'https://api.weixin.qq.com/wxa/msg_sec_check?access_token=' . rawurlencode($token);
        $payloads = [$payload];
        // v2 要求真实 openid；拿不到（或测试场景）时退回 v1，只送 content
        $payloads[] = ['content' => $text];

        $last = ['checked' => false, 'risky' => false, 'err' => 'http'];
        foreach ($payloads as $body) {
            $raw = mp_sec_http($url, json_encode($body, JSON_UNESCAPED_UNICODE), 'POST', 6,
                ['Content-Type: application/json']);
            if ($raw === null) {
                continue;
            }
            $j = json_decode($raw, true);
            if (!is_array($j)) {
                $last = ['checked' => false, 'risky' => false, 'err' => 'bad json'];
                continue;
            }
            $code = isset($j['errcode']) ? (int)$j['errcode'] : -1;
            if ($code === 0) {
                return ['checked' => true, 'risky' => false, 'err' => ''];
            }
            if ($code === 87014) {
                return ['checked' => true, 'risky' => true, 'err' => 'risky'];
            }
            // 其他错误码（未开通、openid 无效、参数错、限频等）记日志后放行
            error_log('mp msg_sec_check skipped: errcode=' . $code .
                ' errmsg=' . (isset($j['errmsg']) ? $j['errmsg'] : ''));
            $last = ['checked' => false, 'risky' => false, 'err' => 'code ' . $code];
        }
        return $last;
    }

    /**
     * 图片安全检测（同步，单张 ≤ 1MB 最佳，最大 10MB）。
     * @return array ['checked'=>bool, 'risky'=>bool, 'err'=>string]
     */
    function mp_img_sec_check(array $conf, $filePath)
    {
        if (!mp_sec_enabled($conf) || !$filePath || !is_file($filePath)) {
            return ['checked' => false, 'risky' => false, 'err' => ''];
        }
        $token = mp_access_token($conf);
        if (!$token) {
            return ['checked' => false, 'risky' => false, 'err' => 'no token'];
        }

        $mime = 'image/jpeg';
        $info = @getimagesize($filePath);
        if (!empty($info['mime'])) {
            $mime = $info['mime'];
        }
        $bin = @file_get_contents($filePath);
        if ($bin === false || $bin === '') {
            return ['checked' => false, 'risky' => false, 'err' => 'read'];
        }

        $boundary = '----mpsec' . bin2hex(random_bytes(8));
        $body = '--' . $boundary . "\r\n"
            . 'Content-Disposition: form-data; name="media"; filename="' . basename($filePath) . '"' . "\r\n"
            . 'Content-Type: ' . $mime . "\r\n\r\n"
            . $bin . "\r\n"
            . '--' . $boundary . "--\r\n";

        $url = 'https://api.weixin.qq.com/wxa/img_sec_check?access_token=' . rawurlencode($token);
        $raw = mp_sec_http($url, $body, 'POST', 10,
            ['Content-Type: multipart/form-data; boundary=' . $boundary, 'Expect:']);
        if ($raw === null) {
            return ['checked' => false, 'risky' => false, 'err' => 'http'];
        }
        $j = json_decode($raw, true);
        if (!is_array($j)) {
            return ['checked' => false, 'risky' => false, 'err' => 'bad json'];
        }
        $code = isset($j['errcode']) ? (int)$j['errcode'] : -1;
        if ($code === 0) {
            return ['checked' => true, 'risky' => false, 'err' => ''];
        }
        if ($code === 87014) {
            return ['checked' => true, 'risky' => true, 'err' => 'risky'];
        }
        error_log('mp img_sec_check skipped: errcode=' . $code . ' errmsg=' . (isset($j['errmsg']) ? $j['errmsg'] : ''));
        return ['checked' => false, 'risky' => false, 'err' => 'code ' . $code];
    }

    /**
     * 从项目数据里挑出「用户填写的文本」，用于送检。
     * 只取白名单字段，避免把整段 JSON（含 base64／URL）扔去检测。
     */
    function mp_project_text($project, $depth = 0)
    {
        $keys = [
            'name' => 1, 'title' => 1, 'addr' => 1, 'address' => 1,
            'note' => 1, 'notes' => 1, 'remark' => 1, 'desc' => 1,
            'text' => 1, 'content' => 1, 'issue' => 1, 'issues' => 1,
            'customer' => 1, 'client' => 1, 'owner' => 1,
            'community' => 1, 'village' => 1, 'summary' => 1,
        ];
        $out = [];
        // $free = true 表示当前处在「已命中白名单字段」的上下文，字符串直接收
        $walk = function ($v, $d, $free) use (&$walk, $keys, &$out) {
            if ($d > 4) {
                return;
            }
            if (is_string($v)) {
                $s = trim($v);
                if ($free && $s !== '' && strlen($s) < 500
                    && strpos($s, 'http') !== 0 && strpos($s, 'data:') !== 0) {
                    $out[] = $s;
                }
                return;
            }
            if (!is_array($v)) {
                return;
            }
            foreach ($v as $k => $vv) {
                if (is_string($k) && isset($keys[strtolower($k)])) {
                    // 命中白名单字段：里面的字符串和子列表都算数
                    $walk($vv, $d + 1, true);
                } elseif (is_array($vv)) {
                    // 普通容器（rooms / quote / photoMeta 等）继续往下找，不改上下文
                    $walk($vv, $d + 1, $free);
                } elseif ($free && is_string($vv)) {
                    // 白名单字段下的字符串列表，如 issues: ['墙面开裂']
                    $walk($vv, $d + 1, true);
                }
            }
        };
        $walk($project, $depth, false);
        // 去重后拼接，单条太长会被接口拒
        $out = array_values(array_unique($out));
        $text = implode("\n", array_slice($out, 0, 60));
        if (strlen($text) > 6000) {
            $text = substr($text, 0, 6000);
        }
        return $text;
    }
}
