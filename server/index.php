<?php
// 公开首页仅返回连通状态，不暴露 PHP 版本、数据库或异常细节。
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
echo json_encode(['ok' => 1]);
