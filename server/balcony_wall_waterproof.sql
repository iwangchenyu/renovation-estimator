-- 阳台补挂「墙面刷防水」。
-- 厨房、卫生间一直有墙面防水；阳台只有地面防水，报价少这一行。
-- 单价与计量沿用 items 表（80 元/㎡，墙面防水历史口径按地面面积计）。
-- 幂等：已挂过就跳过，可重复执行。
INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)
SELECT rt.id, i.category_id, i.id
FROM room_types rt
JOIN items i ON i.name = '墙面刷防水'
WHERE rt.name = '阳台'
  AND NOT EXISTS (
    SELECT 1 FROM roomtype_category_item x
    WHERE x.roomtype_id = rt.id AND x.item_id = i.id
  );
