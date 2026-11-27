#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""导入《王师傅装修2608.xls》：单项价目表 + 100 份真实项目报价。

读 xls（需要 xlrd），产出：
  data/2608/items.csv    单项价目（112 项，含项目实测均价与样本数）
  data/2608/items.json   同上，结构化
  data/2608/stats.json   各空间人工辅材 元/㎡ 分布、项目计数
  data/2608/prices.sql   服务端 items 表改价 SQL
  server/items_2608.sql  87 个新增项目的入库 + 分类 + 空间挂载 SQL（幂等）

不连数据库、不改库。单价以「单项报价参考表」为基准；项目实测样本
（n>=20 且中位数在基准 0.5~1.6 倍内）会把建议价校正到实测中位数。

用法：
  python3 scripts/import_2608.py
  python3 scripts/import_2608.py --src /path/to/王师傅装修2608.xls --out data/2608
"""

import argparse
import csv
import json
import os
import re
import statistics as st
import sys

try:
    import xlrd
except ImportError:
    sys.exit('缺少 xlrd：python3 -m pip install --user xlrd')

NUMERAL = re.compile(r'^[一二三四五六七八九十]+[、.]?$')
RITEM = re.compile(r'^\d+[、.]?$')
UNIT_TAIL = re.compile(r'[（(]\s*(㎡|m|米|项|根|个|块|车|户|组|次|樘|间|套)\s*[）)]\s*$')
# 匹配键：连续的结尾括号全去掉（含「(≥300mm≤800mm正方形)」这类规格说明）
SPEC_TAIL = re.compile(r'\s*[（(][^（()）]*[）)]\s*$')

SECTION_CAT = [
    ('拆除', '拆除'),
    ('铺砖', '铺砖'),
    ('木制作', '木作吊顶'),
    ('油漆', '油漆乳胶漆'),
    ('水电', '水电改造'),
    ('其他费用', '其他费用'),
]

# 服务端 items.id -> 2608 单项表里的项目名（不含单位）。
# 一张单项表项目可以喂给多条库记录（防水同时对应地面/墙面），反之亦然。
DB_MAP = {
    39: ['石膏板直线一级造型吊顶'],
    41: ['绿可木吊顶'],
    42: ['铝扣板吊顶'],
    43: ['成品石膏线'],
    44: ['PU线粘贴'],
    46: ['乳胶漆加色'],
    48: ['石膏线刷乳胶漆'],
    51: ['腻子铲除'],
    52: ['石膏板吊平顶'],
    55: ['拆除门洞'],
    56: ['水泥素灰铲除'],
    58: ['45°阳角'],
    65: ['瓷砖填缝剂填缝'],
    70: ['地砖拆除'],
    71: ['木地板拆除'],
    72: ['防水'],
    73: ['厨卫防水保护'],
    75: ['地面铺装'],
    76: ['墙砖铺贴'],
    83: ['防水'],
    88: ['材料上楼费'],
    89: ['垃圾费'],
    90: ['开关面板安装费'],
    91: ['地面成品保护'],
    92: ['地暖打压'],
}

# 项目表里的叫法 -> 单项表里的叫法（只用于统计样本，不用于改价）
ALIAS = {
    '地砖铺贴': '地面铺装',
    '墙砖铺贴': '墙砖铺贴',
    '地面刷防水': '防水',
    '墙面刷防水': '防水',
    '地面防水保护': '厨卫防水保护',
    '成品石膏线粘贴': '成品石膏线',
    '填缝剂勾缝': '瓷砖填缝剂填缝',
    '倒角海棠角': '45°阳角',
    '墙面腻子基层': '普通腻子基层',
    '材料运费': '材料上楼费',
    '安装费': '开关面板安装费',
    '地面瓷砖拆除': '地砖拆除',
    '地面木地板拆除': '木地板拆除',
}

# 单项表里有、但和服务端同项目计量单位不一致，不能直接改价，单独列出
UNIT_CONFLICT = {
    45: '窗帘盒：单项表 140 元/m，库里 500 元/项',
    54: '瓷砖拆除：单项表按墙厚分 135/125/10/20 元/㎡，库里统一 40 元/㎡',
    66: '墙面找平/拉毛：库里合并了一项，单项表找平 52、拉毛 32',
}

# 单项表漏写单位导致计量方式判断错误的项目，按语义纠正
FACTOR_FIX = {
    '500mm*1000mm墙地砖铺贴': ('顶地', '漏写单位，按㎡计'),
    '单边＞1000mm≤1200mm地砖铺贴': ('顶地', '漏写单位，按㎡计'),
    '加门垛': ('单项', '按门樘计，周长会把整间墙长算进去'),
}

# 单项表里价格明显异常、需要师傅确认的项目（照原价入库，只在产物里标注）
PRICE_FLAGS = {
    '12cm墙砖拆除': '24/18cm 墙拆是 135/125 元/㎡，12cm 只有 10 元/㎡，疑似漏写一位',
}

# 新增项目按工种归类；原有 4 顶面 / 5 墙面 / 6 地面 / 7 其他
CATEGORY_ID = {
    '拆除': 8, '铺砖': 9, '木作吊顶': 10, '油漆乳胶漆': 11,
    '水电改造': 12, '其他费用': 7,
}
CATEGORY_NAME = {8: '拆除项目', 9: '泥瓦项目', 10: '木作项目', 11: '油漆项目', 12: '水电改造'}
ROOM_ID = {'厨房': 3, '卫生间': 4, '阳台': 5, '客厅': 6, '卧室': 7, '餐厅': 8, '其他': 9}


def rooms_for(it):
    """项目挂到哪些空间。挂载只决定「这个项目在哪些空间可选」，
    是否进默认方案由服务端 DEFAULT_KEEP 决定。"""
    cat, name = it['cat'], it['item']
    if cat == '其他费用':
        return [ROOM_ID['其他']]
    if cat == '木作吊顶':
        if '衣柜' in name:
            return [ROOM_ID['客厅'], ROOM_ID['卧室']]
        if '隔断' in name:
            return [ROOM_ID['卫生间'], ROOM_ID['阳台'], ROOM_ID['客厅']]
        if any(k in name for k in ('造型墙', '地台', '花格', '暖气罩', '木工板', '窗帘盒')):
            return [ROOM_ID['客厅'], ROOM_ID['卧室'], ROOM_ID['餐厅']]
    return [ROOM_ID[k] for k in ('厨房', '卫生间', '阳台', '客厅', '卧室', '餐厅')]


def norm(name):
    s = str(name or '').strip().replace('（', '(').replace('）', ')')
    return re.sub(r'\s+', '', s)


def base_of(name):
    """去掉结尾的单位/规格括号，作为项目名的匹配键。"""
    s = norm(name)
    while SPEC_TAIL.search(s):
        s = SPEC_TAIL.sub('', s)
    return s


def parse_unit(name):
    m = UNIT_TAIL.search(norm(name))
    if m:
        u = m.group(1)
        return '米' if u in ('m', '米') else u
    return ''


def factor_for(unit, name):
    if unit == '㎡':
        return '顶地'
    if unit in ('m', '米'):
        return '周长'
    if unit:
        return '单项'
    if '㎡' in name:
        return '顶地'
    if '(m' in name.lower():
        return '周长'
    return '单项'


def to_num(v):
    try:
        f = float(v)
        return f if f == f else None
    except (TypeError, ValueError):
        return None


def section_cat(title):
    for key, cat in SECTION_CAT:
        if key in title:
            return cat
    return '其他费用'


def read_reference(wb):
    sheet = None
    for i in range(wb.nsheets):
        if wb.sheet_by_index(i).name.strip() == '单项报价参考表':
            sheet = wb.sheet_by_index(i)
            break
    if sheet is None:
        raise SystemExit('找不到「单项报价参考表」')

    out = []
    cat = ''
    for r in range(sheet.nrows):
        c0 = str(sheet.cell_value(r, 0)).strip()
        c1 = str(sheet.cell_value(r, 1)).strip()
        if c0 and c1 and not RITEM.match(c0) and not c1.startswith('序号') and (
                '部分' in c1 or '类' in c1 or '乳胶漆' in c1 or '水电' in c1
                or '其他费用' in c1 or '木制作' in c1):
            cat = section_cat(c1)
            continue
        if not c1 or c1.startswith('序号') or '合计' in c1 or '编制说明' in c1:
            continue
        price = to_num(sheet.cell_value(r, 3))
        if price is None or price <= 0:
            continue
        unit = parse_unit(c1)
        out.append({
            'cat': cat,
            'item': c1,
            'key': base_of(c1),
            'unit': unit or ('㎡' if '㎡' in c1 else ('米' if '(m' in c1.lower() else '')),
            'list_price': price,
            'factor': factor_for(unit, c1),
            'desc': str(sheet.cell_value(r, 5)).strip(),
        })
    return out


def read_projects(wb):
    items = {}
    spaces = {}
    totals = set()
    for si in range(wb.nsheets):
        sh = wb.sheet_by_index(si)
        if sh.name.strip() == '单项报价参考表':
            continue
        cur = ''
        floor_qty = None
        for r in range(sh.nrows):
            c0 = str(sh.cell_value(r, 0)).strip()
            c1 = str(sh.cell_value(r, 1)).strip()
            if NUMERAL.match(c0) and c1 and not c1.startswith('序号') and any(
                    k in c1 for k in ('项目', '部分', '其他', '费用')):
                cur = c1
                floor_qty = None
                continue
            if '合计' in c1 or '总计' in c1:
                tot = to_num(sh.cell_value(r, 4))
                if tot and floor_qty and cur:
                    key = None
                    if '厨房' in cur:
                        key = '厨房'
                    elif '卫生间' in cur or '卫浴' in cur:
                        key = '卫生间'
                    elif '阳台' in cur:
                        key = '阳台'
                    elif '墙面顶面' in cur or '客厅卧室' in cur:
                        key = '客卧'
                    if key:
                        spaces.setdefault(key, []).append(tot / floor_qty)
                if c1.strip().startswith('总计') and tot:
                    totals.add(si)
                continue
            name = c1
            if not name or name == '项目':
                continue
            qty = to_num(sh.cell_value(r, 2))
            price = to_num(sh.cell_value(r, 3))
            if not qty or not price or qty <= 0 or price <= 0:
                continue
            items.setdefault(base_of(name), []).append(price)
            if ('地砖铺贴' in name or '地面铺瓷砖' in name) and '拆除' not in name:
                floor_qty = qty
    return items, spaces, totals


def pct(xs, p):
    if not xs:
        return 0
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(len(xs) * p))]


def samples_for(names, proj_items):
    out = []
    for n in names:
        out += proj_items.get(n, [])
        for alias, target in ALIAS.items():
            if target == n:
                out += proj_items.get(alias, [])
    return out


def pick_price(base, samples):
    """单项表价 vs 实测中位数：样本够、量级一致且离散不大时才用实测。"""
    med = st.median(samples) if samples else 0
    if len(samples) >= 12 and med > 0 and 0.5 <= med / base <= 1.6:
        p25, p75 = pct(samples, .25), pct(samples, .75)
        if med > 0 and (p75 - p25) / med <= 0.3:
            return round(med), '实测中位数'
    return round(base), '单项表'


def sql_quote(s):
    return "'" + str(s).replace('\\', '\\\\').replace("'", "''") + "'"


def read_items_dump(path):
    if not os.path.isfile(path):
        return {}
    sql = open(path, encoding='utf-8', errors='replace').read()
    m = re.search(r"INSERT INTO `items` VALUES (.*?);\n", sql, re.S)
    if not m:
        return {}
    out = {}
    for row in re.findall(r"\((\d+),'((?:[^'\\]|\\.|'')*)',(\d+),([\d.]+),", m.group(1)):
        out[int(row[0])] = float(row[3])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.expanduser('~/Desktop/王师傅装修2608.xls'))
    ap.add_argument('--out', default=os.path.join('data', '2608'))
    ap.add_argument('--wiring', default=os.path.join('server', 'items_2608.sql'))
    args = ap.parse_args()

    if not os.path.isfile(args.src):
        sys.exit('找不到源文件：' + args.src)

    wb = xlrd.open_workbook(args.src, on_demand=True)
    ref = read_reference(wb)
    for it in ref:
        fix = FACTOR_FIX.get(it['key'])
        if fix:
            it['factor'] = fix[0]
            it['factor_note'] = fix[1]
    proj_items, spaces, totals = read_projects(wb)
    if not ref:
        sys.exit('单项表没有解析出任何价目')

    dump = read_items_dump(os.path.join('migrate', 'baojia_db.sql'))
    ref_by_key = {}
    for it in ref:
        ref_by_key.setdefault(it['key'], []).append(it)

    # 每条单项价目：补上项目样本、实测中位数、建议价
    for it in ref:
        xs = samples_for([it['key']], proj_items)
        price, how = pick_price(it['list_price'], xs)
        it['samples'] = len(xs)
        it['project_median'] = round(st.median(xs), 2) if xs else ''
        it['rec_price'] = price
        it['rec_from'] = how

    # 服务端每条记录：由映射到的单项价目决定建议价
    updates = []
    for db_id, keys in sorted(DB_MAP.items()):
        cands = [it for k in keys for it in ref_by_key.get(k, [])]
        if not cands:
            print('  警告：DB_MAP #%d 在单项表里找不到 %s' % (db_id, '/'.join(keys)), file=sys.stderr)
            continue
        xs = samples_for(keys, proj_items)
        cur0 = dump.get(db_id)
        # 同名多规格且价格不同（如 PU 线 45/55）时无法判断该取哪条，跳过并提示
        if len(cands) > 1 and max(c['list_price'] for c in cands) - min(c['list_price'] for c in cands) > 0.5:
            print('  跳过 #%d：单项表同名多规格 %s' % (
                db_id, '/'.join('%s=%g' % (c['item'], c['list_price']) for c in cands)), file=sys.stderr)
            continue
        cand = cands[0]
        price, how = pick_price(cand['list_price'], xs)
        cur = dump.get(db_id)
        updates.append({
            'id': db_id, 'item': cand['item'], 'cat': cand['cat'],
            'cur': cur, 'price': price, 'list': cand['list_price'], 'samples': len(xs), 'from': how,
        })

    for it in ref:
        it['db_ids'] = [str(i) for i, keys in DB_MAP.items() if it['key'] in keys]

    os.makedirs(args.out, exist_ok=True)

    with open(os.path.join(args.out, 'items.csv'), 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(['分类', '项目', '单位', '单项表单价', '项目实测中位数', '样本数', '建议价', '依据',
                    '计量方式', '服务端ID', '备注'])
        for r in ref:
            w.writerow([r['cat'], r['item'], r['unit'], r['list_price'], r['project_median'],
                        r['samples'], r['rec_price'], r['rec_from'], r['factor'],
                        ','.join(r['db_ids']), r['desc']])

    with open(os.path.join(args.out, 'items.json'), 'w', encoding='utf-8') as f:
        json.dump(ref, f, ensure_ascii=False, indent=2)

    stats = {
        'source': args.src,
        'sheets': wb.nsheets,
        'reference_items': len(ref),
        'project_sheets': wb.nsheets - 1,
        'project_sheets_with_total': len(totals),
        'mapped_db_rows': len(updates),
        'new_items': sum(1 for r in ref if not r['db_ids']),
        'spaces': {},
    }
    for k, xs in spaces.items():
        if xs:
            stats['spaces'][k] = {
                'n': len(xs), 'p25': round(pct(xs, .25)),
                'median': round(st.median(xs)), 'p75': round(pct(xs, .75)),
                'p90': round(pct(xs, .90)),
            }
    with open(os.path.join(args.out, 'stats.json'), 'w', encoding='utf-8') as f:
        json.dump(stats, f, ensure_ascii=False, indent=2)

    sql = [
        '-- 王师傅装修2608 单项价目导入',
        '-- 生成：python3 scripts/import_2608.py',
        '-- 执行前备份 items 表；执行后把 server/api.php 的 MP_PRICE_VERSION 递增。',
        '-- 单价依据：单项表价；项目样本 >=12、量级一致且离散小时取实测中位数。',
        'START TRANSACTION;',
        '',
    ]
    for u in updates:
        note = '现价 %s' % (('%.0f' % u['cur']) if u['cur'] is not None else '未知')
        if u['cur'] is not None and abs(u['cur'] - u['price']) < 0.5:
            note += '，不变'
        sql.append("UPDATE items SET price = %.2f WHERE id = %d; -- %s（%s，样本 %d）" % (
            u['price'], u['id'], u['item'], note, u['samples']))
    sql += ['', 'COMMIT;', '',
            '-- 单项表里新增的项目见 server/items_2608.sql（入库 + 分类 + 空间挂载）。']
    with open(os.path.join(args.out, 'prices.sql'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(sql) + '\n')

    # 新增项目：先入库，再挂到空间。两条语句都做成幂等，重复执行不会重复插入。
    new_rows = []
    seen_new = set()
    for r in ref:
        if r['db_ids'] or r['item'] in seen_new:
            continue
        seen_new.add(r['item'])
        new_rows.append(r)

    w = [
        '-- 王师傅装修2608 新增项目接入价目表',
        '-- 生成：python3 scripts/import_2608.py',
        '-- 只入库、归类、挂空间；默认报价方案（DEFAULT_KEEP）不含这些选配项：',
        '-- 101 份历史项目报价里 85 项使用次数为 0，另 2 项（普通腻子基层、墙面拉毛）',
        '-- 已被现有方案项覆盖；自动计入只会把估算做高。',
        '-- 执行后递增 server/api.php 的 MP_PRICE_VERSION，清掉价格缓存。',
        'START TRANSACTION;',
        '',
        '-- 工种分类（原有 4 顶面 / 5 墙面 / 6 地面 / 7 其他）',
    ]
    for cid in sorted(CATEGORY_NAME):
        w.append("INSERT IGNORE INTO categories (id, name, room_type_id, is_enabled) "
                 "VALUES (%d, %s, NULL, 1);" % (cid, sql_quote(CATEGORY_NAME[cid])))
    w += ['', '-- 新增项目 %d 条' % len(new_rows)]
    for r in new_rows:
        notes = []
        if r.get('factor_note'):
            notes.append('计量方式：' + r['factor_note'])
        if r['key'] in PRICE_FLAGS:
            notes.append('价格待确认：' + PRICE_FLAGS[r['key']])
        if notes:
            w.append('-- ' + r['item'] + ' · ' + '；'.join(notes))
        w.append(
            "INSERT INTO items (name, category_id, price, factor_type, description)\n"
            "SELECT %s, %d, %.2f, %s, %s FROM DUAL\n"
            "WHERE NOT EXISTS (SELECT 1 FROM items WHERE name = %s);" % (
                sql_quote(r['item']), CATEGORY_ID[r['cat']], r['rec_price'],
                sql_quote(r['factor']), sql_quote(r['desc']), sql_quote(r['item'])))
    w += ['', '-- 挂到空间：只影响「该空间可选」，不影响默认方案']
    for r in new_rows:
        rts = ' UNION ALL '.join('SELECT %d AS rt' % rid for rid in rooms_for(r))
        w.append(
            "INSERT INTO roomtype_category_item (roomtype_id, category_id, item_id)\n"
            "SELECT v.rt, i.category_id, i.id FROM items i\n"
            "JOIN (%s) v\n"
            "WHERE i.name = %s\n"
            "  AND NOT EXISTS (SELECT 1 FROM roomtype_category_item x\n"
            "                  WHERE x.roomtype_id = v.rt AND x.item_id = i.id);" % (
                rts, sql_quote(r['item'])))
    w += ['', 'COMMIT;']
    with open(args.wiring, 'w', encoding='utf-8') as f:
        f.write('\n'.join(w) + '\n')

    print('源文件：%s' % args.src)
    print('工作表：%d 张（单项表 1 + 项目表 %d，其中 %d 张有总计）' % (
        wb.nsheets, wb.nsheets - 1, len(totals)))
    print('单项价目 %d 条；映射服务端 %d 条；待新增 %d 条' % (
        len(ref), len(updates), stats['new_items']))
    print()
    print('各空间人工辅材（元/㎡ 地面面积）：')
    for k, v in stats['spaces'].items():
        print('  %-4s n=%3d  p25=%5d  中位=%5d  p75=%5d  p90=%5d' % (
            k, v['n'], v['p25'], v['median'], v['p75'], v['p90']))
    print()
    print('服务端单价差异：')
    diffs = [u for u in updates if u['cur'] is not None and abs(u['cur'] - u['price']) >= 0.5]
    if diffs:
        for u in diffs:
            print('  #%-3d %-18s %6.0f -> %6.0f  （%s，样本 %d）' % (
                u['id'], u['item'][:18], u['cur'], u['price'], u['from'], u['samples']))
    else:
        print('  无')
    print()
    print('未直接改价的冲突项：')
    for i, why in UNIT_CONFLICT.items():
        print('  #%-3d %s' % (i, why))
    print()
    print('产物：%s/{items.csv,items.json,stats.json,prices.sql}' % args.out)
    print('新增项目入库：%s（%d 条，默认方案不含）' % (args.wiring, len(new_rows)))


if __name__ == '__main__':
    main()
