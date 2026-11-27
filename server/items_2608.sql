-- 王师傅装修2608 新增项目接入价目表
-- 生成：python3 scripts/import_2608.py
-- 只入库、归类、挂空间；默认报价方案（DEFAULT_KEEP）不含这些选配项：
-- 101 份历史项目报价里 85 项使用次数为 0，另 2 项（普通腻子基层、墙面拉毛）
-- 已被现有方案项覆盖；自动计入只会把估算做高。
-- 执行后递增 server/api.php 的 MP_PRICE_VERSION，清掉价格缓存。
START TRANSACTION;

-- 工种分类（原有 4 顶面 / 5 墙面 / 6 地面 / 7 其他）
INSERT IGNORE INTO categories (id, name, room_type_id, is_enabled) VALUES (8, '拆除项目', NULL, 1);
INSERT IGNORE INTO categories (id, name, room_type_id, is_enabled) VALUES (9, '泥瓦项目', NULL, 1);
INSERT IGNORE INTO categories (id, name, room_type_id, is_enabled) VALUES (10, '木作项目', NULL, 1);
INSERT IGNORE INTO categories (id, name, room_type_id, is_enabled) VALUES (11, '油漆项目', NULL, 1);
INSERT IGNORE INTO categories (id, name, room_type_id, is_enabled) VALUES (12, '水电改造', NULL, 1);

-- 新增项目 87 条
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '24cm墙砖拆除(㎡)', 8, 135.00, '顶地', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '24cm墙砖拆除(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '18cm墙砖拆除(㎡)', 8, 125.00, '顶地', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '18cm墙砖拆除(㎡)');
-- 12cm墙砖拆除(㎡) · 价格待确认：24/18cm 墙拆是 135/125 元/㎡，12cm 只有 10 元/㎡，疑似漏写一位
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '12cm墙砖拆除(㎡)', 8, 10.00, '顶地', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '12cm墙砖拆除(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '10cm轻质墙拆除(㎡)', 8, 20.00, '顶地', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '10cm轻质墙拆除(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '砸墙（宽度≤20cm)(项)', 8, 200.00, '单项', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '砸墙（宽度≤20cm)(项)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '砸墙（宽度≤50cm＞20cm)(项)', 8, 260.00, '单项', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '砸墙（宽度≤50cm＞20cm)(项)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '拆除门窗粉刷层(m)', 8, 50.00, '周长', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '拆除门窗粉刷层(m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏线，踢脚线拆除(m)', 8, 15.00, '周长', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏线，踢脚线拆除(m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木质门窗套拆除(项)', 8, 105.00, '单项', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木质门窗套拆除(项)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '地面找平(㎡)', 9, 52.00, '顶地', '海螺水泥中砂,主材甲供,厚度30mm以内,每超过1cm需增加每平12元材料费' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '地面找平(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '墙地砖留缝（用十字卡铺贴工艺）(㎡)', 9, 12.00, '顶地', '留缝砖铺贴，瓷砖粘接剂甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '墙地砖留缝（用十字卡铺贴工艺）(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '单边＜300mm＞200mm墙地砖铺贴(㎡)', 9, 75.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '单边＜300mm＞200mm墙地砖铺贴(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '单边≤２００ｍｍ墙地砖铺贴(㎡)', 9, 190.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '单边≤２００ｍｍ墙地砖铺贴(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '300mm*300mm墙砖铺贴(㎡)', 9, 68.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '300mm*300mm墙砖铺贴(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '400mm*800mm墙地砖铺贴(㎡)', 9, 75.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '400mm*800mm墙地砖铺贴(㎡)');
-- 500mm*1000mm墙地砖铺贴 · 计量方式：漏写单位，按㎡计
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '500mm*1000mm墙地砖铺贴', 9, 98.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '500mm*1000mm墙地砖铺贴');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '1000mm*1000mm地砖铺贴(㎡)', 9, 98.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '1000mm*1000mm地砖铺贴(㎡)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '单边＞800mm≤1000mm地砖铺贴(㎡)', 9, 98.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '单边＞800mm≤1000mm地砖铺贴(㎡)');
-- 单边＞1000mm≤1200mm地砖铺贴 · 计量方式：漏写单位，按㎡计
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '单边＞1000mm≤1200mm地砖铺贴', 9, 130.00, '顶地', '海螺水泥中砂，人工费，瓷砖粘接剂／背涂胶和主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '单边＞1000mm≤1200mm地砖铺贴');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '地面超厚1mm', 9, 13.00, '单项', '海螺水泥中砂，人工费。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '地面超厚1mm');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '墙地砖斜铺（㎡）', 9, 23.00, '顶地', '在铺砖基础上另加。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '墙地砖斜铺（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '波导线铺贴（m)', 9, 35.00, '周长', '海螺水泥中沙，主材甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '波导线铺贴（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '马赛克铺贴（㎡）', 9, 185.00, '顶地', '水泥砂浆粉刷，瓷砖粘接剂粘贴。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '马赛克铺贴（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石材干挂（㎡）', 9, 500.00, '顶地', '' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石材干挂（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '砌24cm墙体（㎡）', 9, 400.00, '顶地', '红砖水泥砂浆砌墙，1:25水泥砂浆粉刷。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '砌24cm墙体（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '砌18cm墙体（㎡）', 9, 380.00, '顶地', '红砖水泥砂浆砌墙，1:25水泥砂浆粉刷。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '砌18cm墙体（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '砌12cm墙体（㎡）', 9, 350.00, '顶地', '红砖水泥砂浆砌墙，1:25水泥砂浆粉刷。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '砌12cm墙体（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '墙面找平（㎡）', 9, 52.00, '顶地', '1:2.5水泥砂浆，墙面粉刷，厚度25mm。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '墙面找平（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '门窗边粉刷（m）', 9, 65.00, '周长', '水泥砂浆，人工费。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '门窗边粉刷（m）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '墙面刷胶（㎡）', 9, 20.00, '顶地', '108胶或者白乳胶稀释滚涂。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '墙面刷胶（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '墙面拉毛（㎡）', 9, 32.00, '顶地', '白乳胶稀释水泥西沙搅拌均匀，滚涂。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '墙面拉毛（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '地暖（㎡）', 9, 120.00, '顶地', '金德/日丰' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '地暖（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏板直线二级造型吊顶（m)', 10, 195.00, '周长', '50国标轻钢龙骨，11mm泰山石膏板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏板直线二级造型吊顶（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏板直线三级造型吊顶（m）', 10, 240.00, '周长', '50国标轻钢龙骨，12mm泰山石膏板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏板直线三级造型吊顶（m）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏板平面造型吊顶（㎡）', 10, 175.00, '顶地', '50国标轻钢龙骨，13mm泰山石膏板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏板平面造型吊顶（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏板圆弧造型吊顶（㎡）', 10, 245.00, '顶地', '50国标轻钢龙骨，14mm泰山石膏板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏板圆弧造型吊顶（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '杉木板吊顶（㎡）', 10, 165.00, '顶地', '3*4木龙骨，免漆杉木板饰面，阴角线收口。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '杉木板吊顶（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏欧式灯盘（个）', 10, 450.00, '单项', '石膏灯盘，安装人工费。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏欧式灯盘（个）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏圆弧线（≤40cm)(个）', 10, 450.00, '单项', '按照圆弧计算。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏圆弧线（≤40cm)(个）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏圆弧线（＞40cm＜80cm)(个）', 10, 600.00, '单项', '按照圆弧计算。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏圆弧线（＞40cm＜80cm)(个）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏倒模（㎡）', 10, 220.00, '顶地', '倒模石膏板，石膏粉粘贴。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏倒模（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '保温墙防裂贴石膏板（㎡）', 10, 120.00, '顶地', '泰山石膏板粘贴' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '保温墙防裂贴石膏板（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏板双面隔墙（㎡）', 10, 260.00, '顶地', '75轻钢龙骨，双面贴石膏板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏板双面隔墙（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '钢化玻璃无框隔断（㎡）', 10, 450.00, '顶地', '10mm钢化玻璃，含五金，不含地毯合页。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '钢化玻璃无框隔断（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '钢化玻璃带框隔断（㎡）', 10, 520.00, '顶地', '10mm钢化玻璃，不锈钢框，含五金，不含地弹合页。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '钢化玻璃带框隔断（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木质衣柜（无柜门）（㎡）', 10, 950.00, '顶地', '5cm饰面背板，双饰面柜体，不含五金。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木质衣柜（无柜门）（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木质衣柜（含钛镁合金门）（㎡）', 10, 1200.00, '顶地', '5cm饰面背板，双饰面柜体，不含五金。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木质衣柜（含钛镁合金门）（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '橡木指接衣柜（无柜门）（㎡）', 10, 1350.00, '顶地', '橡木板柜体，嘉宝莉环保油漆，五金甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '橡木指接衣柜（无柜门）（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '橡木指接衣柜（含柜门）（㎡）', 10, 1800.00, '顶地', '橡木板柜体，嘉宝莉环保油漆，五金甲供。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '橡木指接衣柜（含柜门）（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木质造型墙（㎡）', 10, 500.00, '顶地', '九厘板，木工基层版，3mm面板，嘉宝莉环保油漆。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木质造型墙（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木工板基层板（㎡）', 10, 280.00, '顶地', '木工板打底，人工费。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木工板基层板（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏板造型墙（㎡）', 10, 290.00, '顶地', '3*4木龙骨，9mm泰山石膏板造型。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏板造型墙（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木质窗帘盒（m)', 10, 140.00, '周长', '木工板基层，石膏板贴面。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木质窗帘盒（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木质暖气罩（㎡）', 10, 480.00, '顶地', '木工基层版，3mm面板饰面，嘉宝莉油漆。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木质暖气罩（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木制地台（㎡）', 10, 400.00, '顶地', '4*6木龙骨，木工板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木制地台（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '木制花格（㎡）', 10, 670.00, '顶地', '实木制作，抹色，刷油漆。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '木制花格（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '实木线（m)', 10, 85.00, '周长', '实木制作，抹色，刷油漆。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '实木线（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '奥松板花格（㎡）', 10, 450.00, '顶地', '奥松板制作，刷油漆。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '奥松板花格（㎡）');
-- 加门垛（宽度≤6cm)(m） · 计量方式：按门樘计，周长会把整间墙长算进去
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '加门垛（宽度≤6cm)(m）', 10, 150.00, '单项', '木龙骨基础，面贴木工板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '加门垛（宽度≤6cm)(m）');
-- 加门垛（宽度＞6cm≤10cm)(m) · 计量方式：按门樘计，周长会把整间墙长算进去
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '加门垛（宽度＞6cm≤10cm)(m)', 10, 200.00, '单项', '木龙骨基础，面贴木工板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '加门垛（宽度＞6cm≤10cm)(m)');
-- 加门垛（宽度＞10cm≤50cm)(m) · 计量方式：按门樘计，周长会把整间墙长算进去
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '加门垛（宽度＞10cm≤50cm)(m)', 10, 280.00, '单项', '木龙骨基础，面贴木工板。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '加门垛（宽度＞10cm≤50cm)(m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '普通腻子基层（㎡）', 11, 35.00, '顶地', '顶呱呱粉刷石膏找平，嵌缝石膏阴阳角修补，顶呱呱腻子三遍打磨平整。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '普通腻子基层（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '耐水腻子基层（㎡）', 11, 44.00, '顶地', '顶呱呱粉刷石膏找平，嵌缝石膏阴阳角修补，顶呱呱耐水腻子三遍打磨平整。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '耐水腻子基层（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '保温墙防裂处理（㎡）', 11, 28.00, '顶地', '用白乳胶粘贴，的确良布粘贴2遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '保温墙防裂处理（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT 'pu线刷乳胶漆（m)', 11, 12.00, '周长', '局部修补打磨，刷乳胶漆3遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = 'pu线刷乳胶漆（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '石膏板折叠线刷乳胶漆（m)', 11, 15.00, '周长', '局部修补打磨，刷乳胶漆3遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '石膏板折叠线刷乳胶漆（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '立邦净味120（二合一）（㎡）', 11, 12.00, '顶地', '局部修补打磨，刷乳胶漆3遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '立邦净味120（二合一）（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '立邦净味120（五合一）（㎡）', 11, 14.00, '顶地', '局部修补打磨，刷乳胶漆3遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '立邦净味120（五合一）（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '白色混油（㎡）', 11, 260.00, '顶地', '原子灰补缝，打磨刷底漆2遍，喷白面漆3遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '白色混油（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '清漆', 11, 220.00, '单项', '清理，打磨，刷底漆2遍，刷面漆3遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '清漆');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '文化墙/电视墙刷清漆', 11, 180.00, '单项', '清理，打磨，刷面漆3遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '文化墙/电视墙刷清漆');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '喷透明色漆（㎡）', 11, 300.00, '顶地', '打磨基层，擦底色均匀，底漆2遍，补钉眼缺陷，打磨，刷面漆5遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '喷透明色漆（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '刷乳胶漆人工费（㎡）', 11, 3.00, '顶地', '乳胶漆涂刷人工费，不含基层处理，甲供乳胶漆。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '刷乳胶漆人工费（㎡）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '津成电缆bv2.5(m）', 12, 32.00, '周长', '津成电缆，川路阻燃线管。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '津成电缆bv2.5(m）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '津成电缆bv4.0(m）', 12, 45.00, '周长', '津成电缆，川路阻燃线管。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '津成电缆bv4.0(m）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '津成电缆bv6.0(m）', 12, 55.00, '周长', '津成电缆，川路阻燃线管。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '津成电缆bv6.0(m）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '地盒/分线盒（个）', 12, 12.00, '单项', '86地盒，分线盒，人工费。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '地盒/分线盒（个）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '水电开槽（m)', 12, 12.00, '周长', '开槽人工费。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '水电开槽（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '金德PPR水管20(m)', 12, 65.00, '周长', 'ppr水管，含弯头，接头管件，不含水龙头。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '金德PPR水管20(m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '金德PPR水管25(m)', 12, 75.00, '周长', 'ppr水管，含弯头，接头管件，不含水龙头。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '金德PPR水管25(m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT 'ppr阀门(个）', 12, 90.00, '单项', '金德截止阀。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = 'ppr阀门(个）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '纳米抗菌水管20（m)', 12, 85.00, '周长', '' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '纳米抗菌水管20（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT 'pvc下水50（m)', 12, 80.00, '周长', '川路pcv下水，含管件。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = 'pvc下水50（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT 'pvc下水110（m)', 12, 90.00, '周长', '川路pcv下水，含管件。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = 'pvc下水110（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT 'kbg穿线管（m)', 12, 20.00, '周长', '打磨基层，擦底色均匀，底漆2遍，补钉眼缺陷，打磨，刷面漆5遍。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = 'kbg穿线管（m)');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '暖气移位（组）', 12, 265.00, '单项', '拆除和安装人工费，管件费用另计。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '暖气移位（组）');
INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '垃圾外运费（车）', 7, 1050.00, '单项', '无需外运的不存在此费用。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '垃圾外运费（车）');

-- 挂到空间：只影响「该空间可选」，不影响默认方案
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '24cm墙砖拆除(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '18cm墙砖拆除(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '12cm墙砖拆除(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '10cm轻质墙拆除(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '砸墙（宽度≤20cm)(项)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '砸墙（宽度≤50cm＞20cm)(项)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '拆除门窗粉刷层(m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏线，踢脚线拆除(m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '木质门窗套拆除(项)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '地面找平(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '墙地砖留缝（用十字卡铺贴工艺）(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '单边＜300mm＞200mm墙地砖铺贴(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '单边≤２００ｍｍ墙地砖铺贴(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '300mm*300mm墙砖铺贴(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '400mm*800mm墙地砖铺贴(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '500mm*1000mm墙地砖铺贴'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '1000mm*1000mm地砖铺贴(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '单边＞800mm≤1000mm地砖铺贴(㎡)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '单边＞1000mm≤1200mm地砖铺贴'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '地面超厚1mm'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '墙地砖斜铺（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '波导线铺贴（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '马赛克铺贴（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石材干挂（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '砌24cm墙体（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '砌18cm墙体（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '砌12cm墙体（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '墙面找平（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '门窗边粉刷（m）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '墙面刷胶（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '墙面拉毛（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '地暖（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏板直线二级造型吊顶（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏板直线三级造型吊顶（m）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏板平面造型吊顶（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏板圆弧造型吊顶（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '杉木板吊顶（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏欧式灯盘（个）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏圆弧线（≤40cm)(个）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏圆弧线（＞40cm＜80cm)(个）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏倒模（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '保温墙防裂贴石膏板（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏板双面隔墙（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt) v
WHERE i.name = '钢化玻璃无框隔断（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt) v
WHERE i.name = '钢化玻璃带框隔断（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt) v
WHERE i.name = '木质衣柜（无柜门）（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt) v
WHERE i.name = '木质衣柜（含钛镁合金门）（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt) v
WHERE i.name = '橡木指接衣柜（无柜门）（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt) v
WHERE i.name = '橡木指接衣柜（含柜门）（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '木质造型墙（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '木工板基层板（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏板造型墙（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '木质窗帘盒（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '木质暖气罩（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '木制地台（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '木制花格（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '实木线（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '奥松板花格（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '加门垛（宽度≤6cm)(m）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '加门垛（宽度＞6cm≤10cm)(m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '加门垛（宽度＞10cm≤50cm)(m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '普通腻子基层（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '耐水腻子基层（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '保温墙防裂处理（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = 'pu线刷乳胶漆（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '石膏板折叠线刷乳胶漆（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '立邦净味120（二合一）（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '立邦净味120（五合一）（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '白色混油（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '清漆'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '文化墙/电视墙刷清漆'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '喷透明色漆（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '刷乳胶漆人工费（㎡）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '津成电缆bv2.5(m）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '津成电缆bv4.0(m）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '津成电缆bv6.0(m）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '地盒/分线盒（个）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '水电开槽（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '金德PPR水管20(m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '金德PPR水管25(m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = 'ppr阀门(个）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '纳米抗菌水管20（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = 'pvc下水50（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = 'pvc下水110（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = 'kbg穿线管（m)'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt UNION ALL SELECT 6 AS rt UNION ALL SELECT 7 AS rt UNION ALL SELECT 8 AS rt) v
WHERE i.name = '暖气移位（组）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 9 AS rt) v
WHERE i.name = '垃圾外运费（车）'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);

COMMIT;
