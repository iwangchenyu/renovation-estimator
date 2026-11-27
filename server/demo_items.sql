-- 6 个拆除项接入价目表（2026-11-06）
-- 量房拆改清单早已能记这些项，但价目表没有同名行，报价只能进「待确认」。
-- 单价为人工费口径，与 2608 拆除类条目一致：拆到小区指定堆放点，垃圾外运另计。
-- 只入库与挂空间，默认报价方案不含这些项：勾了才计，不勾不收费。
-- 拆包管挂 厨房/卫生间/阳台：客户端湿区清单都提供这一项。
-- 执行后递增 server/api.php 的 MP_PRICE_VERSION 并部署（$DEMO_ITEMS 同步映射）。
START TRANSACTION;

INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '拆吊柜', 8, 50.00, '单项', '拆除人工费，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '拆吊柜');

INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '拆旧橱柜', 8, 50.00, '单项', '拆除人工费，含台面与柜体，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '拆旧橱柜');

INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '拆马桶', 8, 60.00, '单项', '拆除人工费，含封堵下水口，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '拆马桶');

INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '拆洗手盆', 8, 50.00, '单项', '拆除人工费，含封堵下水口，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '拆洗手盆');

INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '拆花洒', 8, 30.00, '单项', '拆除人工费，含封堵出水口，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '拆花洒');

INSERT INTO items (name, category_id, price, factor_type, description)
SELECT '拆包管', 8, 100.00, '单项', '拆除人工费，含包管饰面与基层，垃圾袋装下楼，运至小区指定地点。' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = '拆包管');

-- 挂到空间：厨房 3 / 卫生间 4 / 阳台 5。只影响该空间可勾选，不进默认方案。
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt) v
WHERE i.name = '拆吊柜'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);

INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt) v
WHERE i.name = '拆旧橱柜'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);

INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 4 AS rt) v
WHERE i.name = '拆马桶'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);

INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 4 AS rt) v
WHERE i.name = '拆洗手盆'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);

INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 4 AS rt) v
WHERE i.name = '拆花洒'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);

INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT v.rt, i.category_id, i.id FROM items i
JOIN (SELECT 3 AS rt UNION ALL SELECT 4 AS rt UNION ALL SELECT 5 AS rt) v
WHERE i.name = '拆包管'
  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x
                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);

COMMIT;
