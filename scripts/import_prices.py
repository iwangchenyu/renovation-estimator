#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""价格表导入：CSV/XLSX -> 差异报告 + 事务 SQL。

不连数据库，只读文件、写 SQL，改库由人确认后执行。
用法：
  python3 scripts/import_prices.py 新价格.xlsx --current 现价.csv --out prices.sql
  python3 scripts/import_prices.py 新价格.csv --out prices.sql --allow-missing

表头认这些别名：
  房间/空间 分类/类别 项目/名称 单价/价格 计量方式/单位 说明/备注
说明列可省；计量方式可省，省了就不改 factor_type。

--current 给的是同一格式的现价表（从库里导出的 CSV/XLSX）；不给也能生成
SQL，只是没法做差异对比和“未变”统计。
"""

import argparse
import csv
import io
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

FACTOR_TYPES = ('周长', '单项', '墙面', '顶地')

ALIASES = {
    'room': ('房间', '空间', 'room'),
    'cat': ('分类', '类别', 'category'),
    'item': ('项目', '名称', '项目名称', 'item'),
    'price': ('单价', '价格', 'price'),
    'factor': ('计量方式', '单位', '计量', 'factor', 'unit'),
    'desc': ('说明', '备注', '描述', 'description'),
}

NS = {
    'm': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    'pr': 'http://schemas.openxmlformats.org/package/2006/relationships',
}


class InputError(Exception):
    pass


# ---------- 读文件 ----------

def read_table(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.xlsx', '.xlsm'):
        rows = _read_xlsx(path)
    elif ext in ('.csv', '.txt'):
        rows = _read_csv(path)
    elif ext == '.xls':
        raise InputError('旧版 .xls 请先在 Excel/WPS 里另存为 .xlsx 或 .csv')
    else:
        raise InputError('不支持的文件类型：' + ext)
    return _to_records(rows, path)


def _read_csv(path):
    raw = open(path, 'rb').read()
    text = None
    for enc in ('utf-8-sig', 'gb18030'):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise InputError('CSV 编码无法识别，请存为 UTF-8')
    return list(csv.reader(io.StringIO(text)))


def _col_letters(ref):
    m = re.match(r'^([A-Z]+)', ref or '')
    if not m:
        return 0
    n = 0
    for ch in m.group(1):
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def _read_xlsx(path):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        shared = []
        if 'xl/sharedStrings.xml' in names:
            root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            for si in root.findall('m:si', NS):
                shared.append(''.join(t.text or '' for t in si.iter('{%s}t' % NS['m'])))

        sheet_path = 'xl/worksheets/sheet1.xml'
        if sheet_path not in names:
            sheets = [n for n in names if n.startswith('xl/worksheets/') and n.endswith('.xml')]
            if not sheets:
                raise InputError('xlsx 里找不到工作表')
            sheet_path = sorted(sheets)[0]

        root = ET.fromstring(z.read(sheet_path))
        out = []
        for row in root.findall('m:sheetData/m:row', NS):
            cells = {}
            for c in row.findall('m:c', NS):
                idx = _col_letters(c.get('r'))
                typ = c.get('t')
                if typ == 'inlineStr':
                    val = ''.join(t.text or '' for t in c.iter('{%s}t' % NS['m']))
                else:
                    v = c.find('m:v', NS)
                    val = v.text if v is not None else ''
                    if typ == 's' and val != '':
                        try:
                            val = shared[int(val)]
                        except (ValueError, IndexError):
                            val = ''
                cells[idx] = val
            if not cells:
                out.append([])
                continue
            width = max(cells) + 1
            out.append([cells.get(i, '') for i in range(width)])
    return out


def _pick(header, key):
    for i, name in enumerate(header):
        if str(name).strip().lower() in [a.lower() for a in ALIASES[key]]:
            return i
    return -1


def _to_records(rows, path):
    if not rows:
        raise InputError('文件是空的')
    header = [str(x).strip() for x in rows[0]]
    idx = {k: _pick(header, k) for k in ALIASES}
    for k in ('room', 'cat', 'item', 'price'):
        if idx[k] < 0:
            raise InputError('表头缺少「%s」列，当前表头：%s' % (ALIASES[k][0], ' | '.join(header)))

    recs = []
    seen = {}
    for n, row in enumerate(rows[1:], start=2):
        def cell(key):
            i = idx[key]
            return str(row[i]).strip() if 0 <= i < len(row) else ''
        item = cell('item')
        if not item:
            continue
        price_raw = cell('price').replace(',', '').replace('¥', '').replace('元', '').strip()
        try:
            price = round(float(price_raw), 2)
        except ValueError:
            raise InputError('第 %d 行单价不是数字：%r' % (n, price_raw))
        if not (0 < price <= 100000):
            raise InputError('第 %d 行单价超出 0–100000：%s' % (n, price_raw))
        factor = cell('factor')
        if factor and factor not in FACTOR_TYPES:
            print('  警告：第 %d 行计量方式「%s」不在 %s 内，报价时按「单项」处理' %
                  (n, factor, '/'.join(FACTOR_TYPES)), file=sys.stderr)
        rec = {
            'room': cell('room') or '其他',
            'cat': cell('cat') or '其他',
            'item': item,
            'price': price,
            'factor': factor,
            'desc': cell('desc'),
            'line': n,
        }
        key = (rec['room'], rec['cat'], rec['item'])
        if key in seen:
            old = seen[key]
            if (old['price'], old['factor'], old['desc']) != (rec['price'], rec['factor'], rec['desc']):
                raise InputError('第 %d 行与第 %d 行重复且内容不一致：%s/%s/%s' %
                                 (n, old['line'], rec['room'], rec['cat'], rec['item']))
            continue
        seen[key] = rec
        recs.append(rec)
    if not recs:
        raise InputError('没有读到有效数据行')
    return recs


# ---------- 校验 ----------

def check_item_consistency(records, label):
    """同一个项目挂在多个房间时，单价和计量方式必须一致，否则改的是一条 items 记录。"""
    by_item = {}
    for r in records:
        by_item.setdefault(r['item'], []).append(r)
    bad = []
    for item, rs in by_item.items():
        prices = {r['price'] for r in rs}
        factors = {r['factor'] for r in rs if r['factor']}
        if len(prices) > 1:
            bad.append('%s：单价 %s（%s）' % (
                item, '/'.join(str(p) for p in sorted(prices)),
                '、'.join('%s/%s' % (r['room'], r['cat']) for r in rs)))
        if len(factors) > 1:
            bad.append('%s：计量方式 %s' % (item, '/'.join(sorted(factors))))
    if bad:
        raise InputError('%s里同一项目出现不同取值：\n  - %s' % (label, '\n  - '.join(bad)))
    return by_item


def index_current(records):
    by_item = {}
    for r in records:
        by_item.setdefault(r['item'], r).setdefault('rooms', set()).add((r['room'], r['cat']))
    return by_item


def sql_quote(s):
    return "'" + str(s).replace('\\', '\\\\').replace("'", "''") + "'"


# ---------- 生成 SQL ----------

def build_sql(new_by_item, cur_by_item, source, allow_missing):
    lines = [
        '-- 价格表导入：%s' % source,
        '-- 生成时间：%s' % __import__('datetime').datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        '-- 执行前请先备份 items / roomtype_category_item，并在测试库跑一遍。',
        '-- 执行后记得递增 server/api.php 里的 MP_PRICE_VERSION，否则旧缓存还会生效一小时。',
        '',
        'START TRANSACTION;',
    ]
    counts = {'update': 0, 'link': 0, 'same': 0, 'missing': 0}
    for item in sorted(new_by_item):
        rs = new_by_item[item]
        r = rs[0]
        cur = cur_by_item.get(item) if cur_by_item else None

        if cur_by_item is not None and cur is None:
            counts['missing'] += 1
            if allow_missing:
                lines.append('-- [缺少] %s（库里没有这个项目，未生成 SQL）' % item)
            continue

        sets = []
        if cur is None or cur['price'] != r['price']:
            sets.append('`price` = %.2f' % r['price'])
        if r['factor'] and (cur is None or cur['factor'] != r['factor']):
            sets.append('`factor_type` = %s' % sql_quote(r['factor']))
        if r['desc'] and (cur is None or cur['desc'] != r['desc']):
            sets.append('`description` = %s' % sql_quote(r['desc']))

        if sets:
            counts['update'] += 1
            old = ('%.2f' % cur['price']) if cur else '?'
            lines.append('-- [更新] %s  %s -> %.2f' % (item, old, r['price']))
            lines.append('UPDATE `items` SET %s WHERE `name` = %s LIMIT 1;' %
                         (', '.join(sets), sql_quote(item)))
        else:
            counts['same'] += 1

        for rr in rs:
            link = (
                'INSERT INTO `roomtype_category_item` (`roomtype_id`, `category_id`, `item_id`)\n'
                'SELECT rt.`id`, c.`id`, i.`id` FROM `room_types` rt, `categories` c, `items` i\n'
                'WHERE rt.`name` = %s AND c.`name` = %s AND i.`name` = %s\n'
                '  AND NOT EXISTS (SELECT 1 FROM `roomtype_category_item` x\n'
                '    WHERE x.`roomtype_id` = rt.`id` AND x.`category_id` = c.`id` AND x.`item_id` = i.`id`)\n'
                'LIMIT 1;' % (sql_quote(rr['room']), sql_quote(rr['cat']), sql_quote(item))
            )
            if cur is not None and (rr['room'], rr['cat']) in (cur.get('rooms') or set()):
                continue
            counts['link'] += 1
            lines.append('-- [补挂] %s / %s / %s' % (rr['room'], rr['cat'], item))
            lines.append(link)

    lines.append('COMMIT;')
    return '\n'.join(lines) + '\n', counts


def report(new_by_item, cur_by_item):
    total = len(new_by_item)
    if cur_by_item is None:
        print('共 %d 个项目；未提供现价表，不做差异对比。' % total)
        return
    upd, new, gone, big = [], [], [], []
    for item, rs in new_by_item.items():
        cur = cur_by_item.get(item)
        if cur is None:
            new.append(item)
            continue
        p0, p1 = cur['price'], rs[0]['price']
        if p0 != p1:
            pct = (p1 - p0) / p0 * 100 if p0 else 0
            upd.append((item, p0, p1, pct))
            if abs(pct) >= 50:
                big.append((item, p0, p1, pct))
    for item in cur_by_item:
        if item not in new_by_item:
            gone.append(item)

    print('本次 %d 项，现价 %d 项' % (total, len(cur_by_item)))
    print('  改价 %d 项，未变 %d 项，库里新增 %d 项，本次未覆盖 %d 项' %
          (len(upd), total - len(upd) - len(new), len(new), len(gone)))
    for item, p0, p1, pct in sorted(upd, key=lambda x: -abs(x[3]))[:15]:
        print('    %-18s %8.2f -> %8.2f  %+.1f%%' % (item, p0, p1, pct))
    if len(upd) > 15:
        print('    ……其余 %d 项见 SQL 注释' % (len(upd) - 15))
    if big:
        print('  注意：%d 项涨跌超过 50%%，请确认不是单位写错：' %
              len(big) + '、'.join(x[0] for x in big[:5]))
    if new:
        print('  新增项目（库里没有）：' + '、'.join(new[:8]) + ('……' if len(new) > 8 else ''))
    if gone:
        print('  本次未覆盖（保留原价）：' + '、'.join(gone[:8]) + ('……' if len(gone) > 8 else ''))


def main():
    ap = argparse.ArgumentParser(description='价格表 CSV/XLSX -> 差异报告 + 事务 SQL')
    ap.add_argument('source', help='新价格表 .csv/.xlsx')
    ap.add_argument('--current', help='现价表 .csv/.xlsx（同格式），用于差异对比')
    ap.add_argument('--out', help='SQL 输出路径，默认打印到屏幕')
    ap.add_argument('--allow-missing', action='store_true',
                    help='新表里有、库里没有的项目只注释不报错')
    args = ap.parse_args()

    try:
        new_records = read_table(args.source)
        new_by_item = check_item_consistency(new_records, '新价格表')
        cur_by_item = None
        if args.current:
            cur_records = read_table(args.current)
            check_item_consistency(cur_records, '现价表')
            cur_by_item = index_current(cur_records)
    except (InputError, OSError, zipfile.BadZipFile) as e:
        print('错误：' + str(e), file=sys.stderr)
        return 1

    report(new_by_item, cur_by_item)
    sql, counts = build_sql(new_by_item, cur_by_item, os.path.basename(args.source), args.allow_missing)

    if counts['missing'] and not args.allow_missing:
        print('\n有 %d 个项目库里没有，已停止生成 SQL。确认是新品后加 --allow-missing 重跑。' %
              counts['missing'], file=sys.stderr)
        return 2

    if args.out:
        with open(args.out, 'w', encoding='utf-8') as f:
            f.write(sql)
        print('\nSQL 已写入 %s（改价 %d 条、补挂 %d 条）' % (args.out, counts['update'], counts['link']))
    else:
        print('\n' + sql)
    return 0


if __name__ == '__main__':
    sys.exit(main())
