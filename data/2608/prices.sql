-- 王师傅装修2608 单项价目导入
-- 生成：python3 scripts/import_2608.py
-- 执行前备份 items 表；执行后把 server/api.php 的 MP_PRICE_VERSION 递增。
-- 单价依据：单项表价；项目样本 >=12、量级一致且离散小时取实测中位数。
START TRANSACTION;

UPDATE items SET price = 165.00 WHERE id = 39; -- 石膏板直线一级造型吊顶（m）（现价 165，不变，样本 1）
UPDATE items SET price = 165.00 WHERE id = 41; -- 绿可木吊顶（㎡）（现价 165，不变，样本 0）
UPDATE items SET price = 160.00 WHERE id = 42; -- 铝扣板吊顶（㎡）（现价 160，不变，样本 180）
UPDATE items SET price = 10.00 WHERE id = 43; -- 成品石膏线（m)（现价 10，不变，样本 63）
UPDATE items SET price = 300.00 WHERE id = 46; -- 乳胶漆加色（项）（现价 300，不变，样本 0）
UPDATE items SET price = 9.00 WHERE id = 48; -- 石膏线刷乳胶漆（m)（现价 9，不变，样本 64）
UPDATE items SET price = 10.00 WHERE id = 51; -- 腻子铲除(㎡)（现价 10，不变，样本 8）
UPDATE items SET price = 160.00 WHERE id = 52; -- 石膏板吊平顶（㎡）（现价 160，不变，样本 0）
UPDATE items SET price = 450.00 WHERE id = 55; -- 拆除门洞(项)（现价 450，不变，样本 0）
UPDATE items SET price = 14.00 WHERE id = 56; -- 水泥素灰铲除(㎡)（现价 14，不变，样本 0）
UPDATE items SET price = 35.00 WHERE id = 58; -- 45°阳角（m)（现价 35，不变，样本 175）
UPDATE items SET price = 10.00 WHERE id = 65; -- 瓷砖填缝剂填缝（㎡）（现价 10，不变，样本 33）
UPDATE items SET price = 40.00 WHERE id = 70; -- 地砖拆除(㎡)（现价 40，不变，样本 13）
UPDATE items SET price = 25.00 WHERE id = 71; -- 木地板拆除(㎡)（现价 20，样本 9）
UPDATE items SET price = 80.00 WHERE id = 72; -- 防水（㎡）（现价 70，样本 311）
UPDATE items SET price = 60.00 WHERE id = 73; -- 厨卫防水保护（㎡）（现价 50，样本 169）
UPDATE items SET price = 86.00 WHERE id = 75; -- 地面铺装(≥300mm≤800mm正方形)(㎡)（现价 80，样本 179）
UPDATE items SET price = 86.00 WHERE id = 76; -- 墙砖铺贴(≥300mm≤600mm长方形）(㎡)（现价 85，样本 358）
UPDATE items SET price = 80.00 WHERE id = 83; -- 防水（㎡）（现价 70，样本 311）
UPDATE items SET price = 760.00 WHERE id = 88; -- 材料上楼费（户）（现价 760，不变，样本 95）
UPDATE items SET price = 650.00 WHERE id = 89; -- 垃圾费（户）（现价 650，不变，样本 77）
UPDATE items SET price = 650.00 WHERE id = 90; -- 开关面板安装费（户）（现价 650，不变，样本 66）
UPDATE items SET price = 8.00 WHERE id = 91; -- 地面成品保护（㎡）（现价 8，不变，样本 0）
UPDATE items SET price = 260.00 WHERE id = 92; -- 地暖打压（次）（现价 260，不变，样本 0）

COMMIT;

-- 单项表里新增的项目见 server/items_2608.sql（入库 + 分类 + 空间挂载）。
