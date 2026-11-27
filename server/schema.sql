-- app_mqs_net · 小程序相关表结构
--
-- 2026-10-27 重写。旧版只写了 3 张表、字段还跟线上对不上（缺 account_type /
-- account / openid），在新环境照它建表会直接报错。这份是从生产库
-- `mysqldump --no-data` 导出的真实结构，只保留小程序会用到的 4 张表。
--
-- 注意：这个库里还有 15 张站点历史表（admins / categories / items / quotes /
-- quotes_rooms / room_types / roomtype_category / settings / templates /
-- template_items / wiki_articles / operation_logs / floorplan_analysis /
-- room_type_items / roomtype_category_item），小程序不依赖，新环境需要的话
-- 单独从生产库导出，不要混进这份文件里。

CREATE TABLE IF NOT EXISTS `users` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `client_id` varchar(64) NOT NULL,
  `account_type` varchar(16) NOT NULL DEFAULT '',
  `account` varchar(64) NOT NULL DEFAULT '',
  `openid` varchar(64) DEFAULT '',
  `role` varchar(16) NOT NULL DEFAULT 'company',
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_client` (`client_id`),
  KEY `idx_account` (`account_type`,`account`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `projects` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `client_id` varchar(64) NOT NULL,
  `account_type` varchar(16) NOT NULL DEFAULT '',
  `account` varchar(64) NOT NULL DEFAULT '',
  `pid` varchar(64) NOT NULL,
  `data` mediumtext NOT NULL,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_account_pid` (`account_type`,`account`,`pid`),
  KEY `idx_client` (`client_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `photos` (
  `id` int(10) unsigned NOT NULL AUTO_INCREMENT,
  `client_id` varchar(64) NOT NULL,
  `openid` varchar(64) NOT NULL DEFAULT '',
  `pid` varchar(64) NOT NULL,
  `node` varchar(32) NOT NULL DEFAULT '',
  `path` varchar(255) NOT NULL,
  `size` int(10) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pid_path` (`pid`,`path`),
  KEY `idx_project` (`client_id`,`pid`),
  KEY `idx_openid_pid` (`openid`,`pid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 工地分享链接吊销记录：签发时间不晚于 revoked_at 的分享令牌一律失效
CREATE TABLE IF NOT EXISTS `share_revocations` (
  `account_type` varchar(16) NOT NULL,
  `account` varchar(64) NOT NULL,
  `pid` varchar(64) NOT NULL,
  `revoked_at` bigint(20) NOT NULL,
  PRIMARY KEY (`account_type`,`account`,`pid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 公司成员：openid 属于哪家公司，以及是否该公司管理员。
-- member_uid 是给客户端看的公开标识，避免同公司成员互相看到 openid。
-- 白名单管理员首次进入公司页时留在 default；普通用户落在各自的个人公司（s 前缀）。
CREATE TABLE IF NOT EXISTS `company_members` (
  `openid` varchar(64) NOT NULL,
  `member_uid` varchar(24) NOT NULL DEFAULT '',
  `display_name` varchar(32) NOT NULL DEFAULT '',
  `company_id` varchar(32) NOT NULL DEFAULT 'default',
  `is_admin` tinyint(1) NOT NULL DEFAULT 0,
  `joined_at` datetime NULL DEFAULT NULL,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`openid`),
  UNIQUE KEY `uk_member_uid` (`member_uid`),
  KEY `idx_company` (`company_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 公司级展示与录入默认值：profile / ui / tpl / local_plan / water_start / mat_price。
-- 与 quote_config 分开：这里不参与计价，成员拉取后覆盖本机设置。
CREATE TABLE IF NOT EXISTS `company_settings` (
  `company_id` varchar(32) NOT NULL DEFAULT 'default',
  `config_key` varchar(32) NOT NULL,
  `config_value` mediumtext NOT NULL,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`company_id`,`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 邀请码：8 位、7 天有效、可多次使用；同公司只保留最新一张。
CREATE TABLE IF NOT EXISTS `company_invites` (
  `code` char(8) NOT NULL,
  `company_id` varchar(32) NOT NULL DEFAULT 'default',
  `inviter_openid` varchar(64) NOT NULL DEFAULT '',
  `invite_admin` tinyint(1) NOT NULL DEFAULT 0,
  `max_uses` int NOT NULL DEFAULT 50,
  `uses` int NOT NULL DEFAULT 0,
  `revoked` tinyint(1) NOT NULL DEFAULT 0,
  `expires_at` datetime NOT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`code`),
  KEY `idx_company` (`company_id`,`revoked`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 报价配置：系数/方案项从代码移到数据库，调价不用改代码重新部署。
-- 按公司隔离：同一个 key 每家公司各存一份，没有配置的公司回退 default 公司的值。
-- config_value 存 JSON；代码里有默认值兜底，表空着也能跑。
-- 可配置的 key：grade_factor / full_ratio / old_surcharge / mgmt_fee /
-- room_factor / default_keep / main_material / wallcloth_price
CREATE TABLE IF NOT EXISTS `quote_config` (
  `company_id` varchar(32) NOT NULL DEFAULT 'default',
  `config_key` varchar(64) NOT NULL,
  `config_value` text NOT NULL,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`company_id`,`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 公司单项价：只覆盖 items.price，项目与空间挂载仍共享全局价目表。
-- 没有记录（含 default 公司）时用 items.price，升级前后口径不变。
CREATE TABLE IF NOT EXISTS `company_item_price` (
  `company_id` varchar(32) NOT NULL DEFAULT 'default',
  `item_id` int(11) NOT NULL,
  `price` decimal(10,2) NOT NULL,
  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`company_id`,`item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 说明：projects.data 存整个项目的 JSON（含量房/报价/材料/品牌/施工各分区），
-- 多设备合并策略在客户端 utils/api.js 的 mergeProjects 里，按分区时间戳挑新版。
