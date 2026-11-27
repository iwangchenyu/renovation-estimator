// 项目记录的形态闸门。rooms / photos / construction 一旦被写坏
// （外部备份里 rooms 是对象），客户档案列表、相册扫描、删除项目都会当场抛异常，
// 真实客户记录在界面上直接消失且删不掉。所以进存储（导入）和读存储两条边界都要过这里。
// quote / sumFloor 这两类不会抛异常，但坏值会一路显示出去：
// 列表里渲染成「[object Object]㎡」、详情页的报价区整块空白，
// 师傅会以为报价丢了，所以同样按脏字段处理。

function isPlainObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

// 面积合计只有三种合法写法：缺失/空、数字、纯数字字符串（量房页存的是 toFixed(1)）。
function isAreaValue(v) {
  if (v === undefined || v === null) return true;
  if (typeof v === 'number') return isFinite(v);
  if (typeof v === 'string') return /^\s*(-?\d+(\.\d+)?)?\s*$/.test(v);
  return false;
}

// 合格返回空串；不合格返回短说明，供导入结果拼提示
function inspect(p) {
  if (!isPlainObj(p)) return '不是项目记录';
  if (p.rooms !== undefined && p.rooms !== null && !Array.isArray(p.rooms)) {
    return 'rooms 不是房间列表';
  }
  if (Array.isArray(p.rooms)) {
    for (var i = 0; i < p.rooms.length; i++) {
      var r = p.rooms[i];
      if (!isPlainObj(r)) return '第 ' + (i + 1) + ' 间房不是对象';
      if (r.photos !== undefined && r.photos !== null && !Array.isArray(r.photos)) {
        return '第 ' + (i + 1) + ' 间房的照片不是列表';
      }
      if (r.photoMeta !== undefined && r.photoMeta !== null && !isPlainObj(r.photoMeta)) {
        return '第 ' + (i + 1) + ' 间房的照片信息不是对象';
      }
    }
  }
  if (p.construction !== undefined && p.construction !== null && !isPlainObj(p.construction)) {
    return '施工记录不是对象';
  }
  if (p.constructionMeta !== undefined && p.constructionMeta !== null && !isPlainObj(p.constructionMeta)) {
    return '施工照片信息不是对象';
  }
  if (p.quote !== undefined && p.quote !== null && !isPlainObj(p.quote)) return '报价记录不是对象';
  if (!isAreaValue(p.sumFloor)) return '地面合计不是数字';
  if (!isAreaValue(p.sumWall)) return '计价墙面合计不是数字';
  return '';
}

// 读取侧兜底：把已经躺在存储里的脏字段按「没有」处理，返回同一个对象。
// 只动坏字段，正常记录原样返回；不碰 updatedAt，否则云端合并会把它当成最新改动。
function repair(p) {
  if (!isPlainObj(p)) return p;

  var raw = p.rooms;
  if (raw !== undefined && raw !== null && !Array.isArray(raw)) p.rooms = [];
  else if (Array.isArray(raw)) {
    var fixed = [];
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (!isPlainObj(r)) continue;
      if (r.photos !== undefined && r.photos !== null && !Array.isArray(r.photos)) r.photos = [];
      if (r.photoMeta !== undefined && r.photoMeta !== null && !isPlainObj(r.photoMeta)) delete r.photoMeta;
      fixed.push(r);
    }
    if (fixed.length !== raw.length) p.rooms = fixed;
  }

  if (p.construction !== undefined && p.construction !== null && !isPlainObj(p.construction)) {
    p.construction = {};
  }
  if (isPlainObj(p.construction)) {
    Object.keys(p.construction).forEach(function (k) {
      var v = p.construction[k];
      if (v !== undefined && v !== null && !Array.isArray(v)) delete p.construction[k];
    });
  }
  if (p.constructionMeta !== undefined && p.constructionMeta !== null && !isPlainObj(p.constructionMeta)) {
    p.constructionMeta = {};
  }
  if (p.quote !== undefined && p.quote !== null && !isPlainObj(p.quote)) p.quote = {};
  if (!isAreaValue(p.sumFloor)) p.sumFloor = '0.0';
  if (!isAreaValue(p.sumWall)) p.sumWall = '0.0';
  return p;
}

// 列表读取入口：逐条归位，脏记录保留在结果里（用户才看得到、才删得掉）
function repairList(list) {
  if (!Array.isArray(list)) return [];
  return list.map(repair);
}

module.exports = {
  inspect: inspect,
  repair: repair,
  repairList: repairList
};
