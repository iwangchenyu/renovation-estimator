<?php
/**
 * push 时的分区保护。
 *
 * 背景：客户端 mergeProjects 只在「拉取」时做分区合并，push 是整项目覆盖。
 * 于是两部手机出现这个顺序时，新数据会被旧数据盖掉：
 *   A 改了报价 → 没推
 *   B 改了量房 → 推上去（此时云端是 B 的版本）
 *   A 推上去    → 整个项目被 A 的版本覆盖，B 的量房丢了
 *
 * 这里在服务端做一道保护：逐个分区比较 sectionTimes，
 * 云端某个分区比 incoming 新，就保留云端的那个分区，不被旧版本盖回去。
 * 房间（rooms）按 id 对齐取并集，两边都改过同一间时取 updatedAt 较新的。
 *
 * 只做「不倒退」的保护，不做更复杂的自动合并——精细合并仍由客户端 pull 完成，
 * 这样两边逻辑不会打架。
 */

if (!function_exists('mp_section_keys')) {

    function mp_section_keys()
    {
        return ['measure', 'quote', 'material', 'brand', 'construction'];
    }

    /**
     * 量房数据存在项目顶层，没有 measure 子对象。
     * 只保护 $out['measure'] 等于没保护：旧设备 push 时 $out = $new 会把
     * 客户姓名/电话/地址盖回旧值，却保留新的 sectionTimes.measure，
     * 新设备 pull 时因时间戳相等跳过合并，这些字段就永久丢了。
     * 字段清单与客户端 api.js 的 MEASURE_FIELDS 一致。
     */
    function mp_measure_fields()
    {
        return ['name', 'phone', 'addr', 'surveyor', 'date', 'time', 'layout', 'lat', 'lng',
                'sumFloor', 'sumWall', 'totalRooms', 'incompleteRooms'];
    }

    /**
     * 跟着某个分区走的顶层字段：分区保留云端那份时，这些字段也要一起保留。
     */
    function mp_section_extra_fields($k)
    {
        if ($k === 'measure') return mp_measure_fields();
        // 报价口径设置与手改项属于报价分区，不在 SECTION_KEYS 里，同样会被整项目覆盖
        if ($k === 'quote') return ['quoteSetup', 'quoteEdits'];
        return [];
    }

    function mp_keep_fields(array $src, array &$out, array $fields)
    {
        foreach ($fields as $f) {
            if (array_key_exists($f, $src)) $out[$f] = $src[$f];
            else unset($out[$f]);
        }
    }

    function mp_num($v)
    {
        return is_numeric($v) ? (float)$v : 0;
    }

    /**
     * 房间合并：按 id 对齐；没有 id 的老数据按出现顺序配对。
     * 两边都有的房间取 updatedAt 较新的一整间。
     */
    function mp_merge_rooms(array $oldRooms, array $newRooms)
    {
        $byKey = [];   // key => ['room'=>, 'time'=>]
        $order = [];

        $push = function (array $room, $index) use (&$byKey, &$order) {
            $id = isset($room['id']) ? (string)$room['id'] : '';
            $key = $id !== '' ? ('id:' . $id) : ('i:' . $index);
            $t = isset($room['updatedAt']) ? mp_num($room['updatedAt']) : 0;
            if (!isset($byKey[$key])) {
                $byKey[$key] = ['room' => $room, 'time' => $t];
                $order[] = $key;
                return;
            }
            if ($t >= $byKey[$key]['time']) {
                $byKey[$key] = ['room' => $room, 'time' => $t];
            }
        };

        foreach ($oldRooms as $i => $r) {
            if (is_array($r)) $push($r, $i);
        }
        foreach ($newRooms as $i => $r) {
            if (is_array($r)) $push($r, $i);
        }

        $out = [];
        foreach ($order as $k) {
            $out[] = $byKey[$k]['room'];
        }
        return $out;
    }

    /**
     * 施工照片合并：以节点为键，两边的数组取并集去重。
     */
    function mp_merge_construction($oldC, $newC)
    {
        $o = is_array($oldC) ? $oldC : [];
        $n = is_array($newC) ? $newC : [];
        $out = [];
        foreach (array_keys($o) + array_keys($n) as $k) {
            $a = (isset($o[$k]) && is_array($o[$k])) ? $o[$k] : [];
            $b = (isset($n[$k]) && is_array($n[$k])) ? $n[$k] : [];
            $merged = [];
            $seen = [];
            foreach (array_merge($a, $b) as $p) {
                if (!is_string($p) || $p === '' || isset($seen[$p])) continue;
                $seen[$p] = 1;
                $merged[] = $p;
            }
            $out[$k] = $merged;
        }
        return $out;
    }

    /**
     * 云端已有旧版本时，保护较新的分区不被 incoming 的旧版本覆盖。
     * @return array 合并后的项目（直接用于写库）
     */
    function mp_protect_sections(array $old, array $new)
    {
        $out = $new;

        $ot = (isset($old['sectionTimes']) && is_array($old['sectionTimes'])) ? $old['sectionTimes'] : [];
        $nt = (isset($new['sectionTimes']) && is_array($new['sectionTimes'])) ? $new['sectionTimes'] : [];
        if (!isset($out['sectionTimes']) || !is_array($out['sectionTimes'])) {
            $out['sectionTimes'] = [];
        }

        foreach (mp_section_keys() as $k) {
            $ov = isset($ot[$k]) ? mp_num($ot[$k]) : 0;
            $nv = isset($nt[$k]) ? mp_num($nt[$k]) : 0;
            if ($ov > $nv) {
                // 云端这个分区更新：保留云端的，别被旧版本盖回去
                if (isset($old[$k])) $out[$k] = $old[$k];
                $out['sectionTimes'][$k] = $ot[$k];
                mp_keep_fields($old, $out, mp_section_extra_fields($k));
            } else {
                if (isset($new[$k])) $out[$k] = $new[$k];
                if ($nv > 0 || isset($nt[$k])) $out['sectionTimes'][$k] = $nt[$k];
            }
        }
        // 客户端可能没传 sectionTimes，此时把两边已知的最大值都补上
        foreach ($ot as $k => $v) {
            if (!isset($out['sectionTimes'][$k])) $out['sectionTimes'][$k] = $v;
        }

        $or = (isset($old['rooms']) && is_array($old['rooms'])) ? $old['rooms'] : [];
        $nr = (isset($new['rooms']) && is_array($new['rooms'])) ? $new['rooms'] : [];
        if ($or && $nr) {
            $out['rooms'] = mp_merge_rooms($or, $nr);
        } elseif ($or && !$nr) {
            // incoming 没带房间（例如只在别的分区改了东西），别把云端的房间清空
            $out['rooms'] = $or;
        }

        if (isset($old['construction']) || isset($new['construction'])) {
            $out['construction'] = mp_merge_construction(
                isset($old['construction']) ? $old['construction'] : [],
                isset($new['construction']) ? $new['construction'] : []
            );
        }

        // 节点完成状态跟 construction 分区走：云端施工分区更新时，保留云端的标记，
        // 否则另一台手机的旧状态会把「已完成」改回去。
        if (isset($old['constructionState']) || isset($new['constructionState'])) {
            $ovC = isset($ot['construction']) ? mp_num($ot['construction']) : 0;
            $nvC = isset($nt['construction']) ? mp_num($nt['construction']) : 0;
            $stateSrc = ($ovC > $nvC) ? $old : $new;
            if (isset($stateSrc['constructionState'])) {
                $out['constructionState'] = $stateSrc['constructionState'];
            }
        }

        // 删除墓碑取并集：任一侧删过的房间都不该复活
        $od = (isset($old['deletedRooms']) && is_array($old['deletedRooms'])) ? $old['deletedRooms'] : [];
        $nd = (isset($new['deletedRooms']) && is_array($new['deletedRooms'])) ? $new['deletedRooms'] : [];
        if ($od || $nd) {
            $mergedDel = $od;
            foreach ($nd as $rk => $tv) {
                if (!isset($mergedDel[$rk]) || mp_num($tv) > mp_num($mergedDel[$rk])) {
                    $mergedDel[$rk] = $tv;
                }
            }
            $out['deletedRooms'] = $mergedDel;
        }

        return $out;
    }
}
