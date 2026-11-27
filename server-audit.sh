#!/bin/bash
# app.mqs.net 只读审计采集脚本（不修改任何文件、不写数据库）
# 用法：上传到服务器后执行  bash server-audit.sh > audit.txt 2>&1
# 数据库部分：把 DB_PASS 换成实际密码（或先 export DB_PASS='xxx'）
DB_USER="${DB_USER:-app_mqs_net}"
DB_PASS="${DB_PASS:-PUT_DB_PASSWORD_HERE}"
DB_NAME="${DB_NAME:-app_mqs_net}"
WEBROOT="${WEBROOT:-/www/wwwroot/app.mqs.net}"

line() { echo; echo "===== $* ====="; }

line "1. 系统与账号"
id; uname -a; hostnamectl 2>/dev/null | head -4
echo "--- 可登录账号 ---"; awk -F: '$3>=1000 || $1=="root" {print $1,$3,$7}' /etc/passwd

line "2. PHP"
php -v 2>&1 | head -2
php -r 'echo "expose_php=",ini_get("expose_php")," display_errors=",ini_get("display_errors")," upload_max=",ini_get("upload_max_filesize")," post_max=",ini_get("post_max_size"),"\n";'
echo "--- php.ini 路径 ---"; php --ini | head -3

line "3. Nginx"
nginx -v 2>&1
echo "--- app.mqs.net 站点配置 ---"
CFG=$(ls /www/server/panel/vhost/nginx/*app.mqs.net* 2>/dev/null | head -1)
echo "config: $CFG"
[ -n "$CFG" ] && cat "$CFG"
echo "--- 是否强制 HTTPS / 敏感目录 deny ---"
[ -n "$CFG" ] && grep -nE 'listen|return 301|ssl_protocols|location|deny|allow|autoindex|\.php' "$CFG" | head -40

line "4. 站点根目录"
ls -la "$WEBROOT" 2>/dev/null | head -40
echo "--- 旧站遗留脚本是否还在 ---"
for f in quote_view.php quote_download.php ai_assistant.php includes storage iseyu index.html robots.txt sitemap.xml config.php lib; do
  [ -e "$WEBROOT/$f" ] && echo "EXISTS  $f" || echo "absent  $f"
done
echo "--- 敏感文件权限（应 600/640 且不在 web 根）---"
find "$WEBROOT" -maxdepth 3 \( -name 'config*.php' -o -name '*.sql' -o -name '.env' -o -name '*.log' \) -printf '%M %u:%g %p\n' 2>/dev/null | head -20

line "5. uploads 目录"
ls -la "$WEBROOT/uploads" 2>/dev/null | head -10
du -sh "$WEBROOT/uploads" 2>/dev/null
echo "--- 近 7 天新增文件数 ---"
find "$WEBROOT/uploads" -type f -mtime -7 2>/dev/null | wc -l
echo "--- 文件总数与总大小 ---"
find "$WEBROOT/uploads" -type f 2>/dev/null | wc -l

line "6. 数据库"
mysql -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" -N -B -e "SHOW TABLES;" 2>&1 | head -40
echo "--- 各表行数 ---"
mysql -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" -N -B -e "
SELECT table_name, table_rows FROM information_schema.tables
WHERE table_schema='$DB_NAME' ORDER BY table_rows DESC;" 2>&1 | head -30
echo "--- projects / photos / users 实际计数 ---"
mysql -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" -N -B -e "
SELECT 'projects', COUNT(*) FROM projects
UNION ALL SELECT 'photos', COUNT(*) FROM photos
UNION ALL SELECT 'users', COUNT(*) FROM users;" 2>&1
echo "--- 表结构（projects/photos/users）---"
mysql -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" -e "SHOW COLUMNS FROM projects; SHOW COLUMNS FROM photos; SHOW COLUMNS FROM users;" 2>&1 | head -40
echo "--- 是否存在明文口令/密钥字段 ---"
mysql -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" -N -B -e "
SELECT table_name,column_name FROM information_schema.columns
WHERE table_schema='$DB_NAME' AND (column_name LIKE '%pass%' OR column_name LIKE '%secret%' OR column_name LIKE '%token%' OR column_name LIKE '%key%');" 2>&1

line "7. 定时任务"
crontab -l 2>&1 | head -20
ls -la /etc/cron.d/ 2>/dev/null | head -10
ls -la /var/spool/cron/crontabs/ 2>/dev/null | head

line "8. 日志（最近错误）"
for f in "$WEBROOT"/../wwwlogs/app.mqs.net.log "$WEBROOT"/../wwwlogs/app.mqs.net.error.log /var/log/nginx/error.log; do
  [ -f "$f" ] && { echo "--- $f ($(du -h "$f" | cut -f1)) ---"; tail -15 "$f"; }
done
ls -la /www/wwwlogs/ 2>/dev/null | head -10

line "9. 磁盘与内存"
df -h / /www 2>/dev/null | head -5
free -m | head -3

line "10. 防火墙 / 端口"
ss -lntp 2>/dev/null | head -20
ufw status 2>/dev/null | head -10
iptables -S 2>/dev/null | head -15

line "11. 最近被改动的 PHP 文件（判断线上版本与本地是否一致）"
find "$WEBROOT" -maxdepth 2 -name '*.php' -printf '%TY-%Tm-%Td %TH:%TM  %p\n' 2>/dev/null | sort -r | head -15
echo "--- 关键文件的 md5 ---"
md5sum "$WEBROOT"/api.php "$WEBROOT"/upload.php "$WEBROOT"/lib/mp-auth.php 2>/dev/null

line "12. 备份文件（应移到 web 根之外）"
find "$WEBROOT" -maxdepth 2 \( -name '*.bak*' -o -name '*.zip' -o -name '*.tar.gz' -o -name '*.sql' -o -name '*~' \) -printf '%M %s %p\n' 2>/dev/null | head -20

line "采集完成"
