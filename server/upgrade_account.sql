-- app_mqs_net 库升级：多账号体系（手机号/口令/微信openid），支持一账号多设备
-- 仅操作 app_mqs_net 库

-- users：增加账号字段（一个设备=一条记录，同一账号多设备=多条记录）
ALTER TABLE users ADD COLUMN account_type VARCHAR(16) NOT NULL DEFAULT '' AFTER client_id;
ALTER TABLE users ADD COLUMN account VARCHAR(64) NOT NULL DEFAULT '' AFTER account_type;
ALTER TABLE users ADD KEY idx_account (account_type, account);

-- projects：增加账号字段，唯一键改为 账号+pid（跨设备聚合），保留client_id兼容旧数据
ALTER TABLE projects ADD COLUMN account_type VARCHAR(16) NOT NULL DEFAULT '' AFTER client_id;
ALTER TABLE projects ADD COLUMN account VARCHAR(64) NOT NULL DEFAULT '' AFTER account_type;
ALTER TABLE projects DROP INDEX uk_client_pid;
ALTER TABLE projects ADD UNIQUE KEY uk_account_pid (account_type, account, pid);
ALTER TABLE projects ADD KEY idx_client (client_id);
