/* 现场量房记录单 - 纯静态，无外部依赖 */
(function () {
  "use strict";

  var ROOM_PRESETS = ["客厅","餐厅","主卧","次卧","儿童房","书房","厨房","卫生间","阳台","玄关","衣帽间","自定义"];
  var ISSUES = [
    { k: "seep",    t: "墙面渗水/返潮" },
    { k: "hollow",  t: "空鼓/开裂" },
    { k: "electric",t: "电路老化需改" },
    { k: "pipe",    t: "水管锈蚀老化" },
    { k: "doorwin", t: "门窗破损/密封差" },
    { k: "leak",    t: "存在漏水点" },
    { k: "demo",    t: "有需拆除项" }
  ];
  var IDX_KEY = "mn-index";
  function itemKey(id) { return "mn-item-" + id; }

  // ---------- 工具 ----------
  function rid() { return "r" + Math.random().toString(36).slice(2, 9); }
  function nowISO() {
    var t = new Date();
    return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
  }
  function nowDT() {
    var t = new Date();
    var p = function (n) { return String(n).padStart(2, "0"); };
    return t.getFullYear() + "-" + p(t.getMonth() + 1) + "-" + p(t.getDate()) + "T" + p(t.getHours()) + ":" + p(t.getMinutes());
  }
  function readLS(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function writeLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  var warnedQuota = false;
  function quotaWarn() {
    if (warnedQuota) return;
    warnedQuota = true;
    alert("本地存储空间不足，本次内容可能未保存。请尽快点「备份导出」留存，或删除部分历史单/照片。");
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) && n > 0 ? n : 0; }
  function fmt(n) { if (!n) return "0"; return (Math.round(n * 100) / 100).toString(); }
  function roomDisplayName(r) { return r.name === "自定义" ? (r.custom || "自定义房间") : r.name; }

  function compressImage(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var maxW = 600;
        var scale = Math.min(1, maxW / img.width);
        var cv = document.createElement("canvas");
        cv.width = Math.round(img.width * scale);
        cv.height = Math.round(img.height * scale);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        cb(cv.toDataURL("image/jpeg", 0.7));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // ---------- 存储 / 多单 ----------
  function blankItem() {
    return { base: { name: "", addr: "", date: nowDT(), layout: "", surveyor: "", geo: "" }, rooms: [] };
  }
  function getIndex() { return readLS(IDX_KEY) || []; }
  function setIndex(arr) { writeLS(IDX_KEY, arr); }
  function saveCurrent() {
    var id = state.id;
    if (!writeLS(itemKey(id), state.data)) quotaWarn();
    var idx = getIndex();
    var meta = {
      id: id,
      title: (state.data.base.name || state.data.base.addr || "未命名量房单"),
      date: state.data.base.date || "",
      rooms: state.data.rooms.filter(function (r) { return num(r.len) || num(r.wid); }).length
    };
    var i = idx.findIndex(function (x) { return x.id === id; });
    if (i >= 0) idx[i] = meta; else idx.push(meta);
    setIndex(idx);
  }

  var state = { id: null, data: blankItem() };

  function loadItem(id) {
    var d = readLS(itemKey(id));
    state.id = id;
    state.data = d || blankItem();
    fillBase();
    render();
  }
  function ensureSeed() {
    var idx = getIndex();
    if (!idx.length) {
      var id = rid();
      state.id = id;
      state.data = blankItem();
      state.data.rooms.push({ id: rid(), name: "客厅", custom: "", len: "", wid: "", height: "2.75", doors: "", note: "", issues: [], photos: [] });
      saveCurrent();
    } else {
      loadItem(idx[0].id);
    }
  }

  // ---------- 计算与校验 ----------
  function roomCalc(r) {
    var L = num(r.len), W = num(r.wid), H = num(r.height) || 2.75, D = num(r.doors);
    var floor = num(r.floorManual) || L * W;
    var wall = Math.max(0, 2 * (L + W) * H - D);
    return { floor: floor, wall: wall };
  }
  function isValidRoom(r) { return num(r.len) > 0 || num(r.wid) > 0 || num(r.floorManual) > 0; }
  function roomErrors(r) {
    var errs = {};
    if (num(r.len) && (num(r.len) > 50)) errs.len = "长度超出合理范围";
    if (num(r.wid) && (num(r.wid) > 50)) errs.wid = "宽度超出合理范围";
    var H = num(r.height);
    if (H && (H <= 0 || H > 6)) errs.height = "层高应在0-6m";
    var L = num(r.len), W = num(r.wid), D = num(r.doors);
    if (D && D > 2 * (L + W) * H) errs.doors = "门窗面积大于墙面，核对数值";
    return errs;
  }

  // ---------- DOM 引用 ----------
  var listEl = document.getElementById("room-list");

  function presetOptions(sel) {
    return ROOM_PRESETS.map(function (p) {
      return '<option value="' + p + '"' + (p === sel ? " selected" : "") + ">" + p + "</option>";
    }).join("");
  }
  function issueChips(selected) {
    return ISSUES.map(function (it) {
      var on = selected.indexOf(it.k) >= 0 ? " on" : "";
      return '<button type="button" class="issue-chip' + on + '" data-issue="' + it.k + '">' + it.t + "</button>";
    }).join("");
  }
  function photoThumbs(r) {
    return (r.photos || []).map(function (src, i) {
      return '<div class="photo-thumb"><img src="' + src + '" alt="现场照片" /><button type="button" class="photo-del" data-photo-del="' + i + '">×</button></div>';
    }).join("");
  }

  function roomCard(r) {
    var c = roomCalc(r);
    var customShow = r.name === "自定义" ? "" : "hidden";
    return (
      '<div class="group-card room-card" data-id="' + r.id + '">' +
        '<div class="room-head">' +
          '<div class="room-name-title">' + roomDisplayName(r) + "</div>" +
          '<div class="room-ops">' +
            '<button type="button" class="op-btn" data-move="up" title="上移房间">↑</button>' +
            '<button type="button" class="op-btn" data-move="down" title="下移房间">↓</button>' +
            '<button type="button" class="room-del" data-del="' + r.id + '">删除房间</button>' +
          "</div>" +
        "</div>" +
        '<div class="field"><label class="field-label">房间类型</label>' +
          '<select class="select" data-f="name">' + presetOptions(r.name) + "</select>" +
        "</div>" +
        '<div class="field ' + customShow + '" data-custom-field><label class="field-label">自定义房间名</label>' +
          '<input type="text" class="input-plain" data-f="custom" value="' + (r.custom || "") + '" placeholder="如：储物间、过道" />' +
        "</div>" +
        '<div class="size-grid">' +
          '<div class="field unit-suffix" data-unit="m" data-ef="len"><label class="field-label">长</label>' +
            '<input type="number" class="input-plain" data-f="len" value="' + r.len + '" step="0.01" min="0" inputmode="decimal" placeholder="0.00" />' +
            '<div class="field-err"></div>' +
          "</div>" +
          '<div class="field unit-suffix" data-unit="m" data-ef="wid"><label class="field-label">宽</label>' +
            '<input type="number" class="input-plain" data-f="wid" value="' + r.wid + '" step="0.01" min="0" inputmode="decimal" placeholder="0.00" />' +
            '<div class="field-err"></div>' +
          "</div>" +
          '<div class="field unit-suffix" data-unit="m" data-ef="height"><label class="field-label">层高</label>' +
            '<input type="number" class="input-plain" data-f="height" value="' + r.height + '" step="0.01" min="0" inputmode="decimal" placeholder="2.75" />' +
            '<div class="field-err"></div>' +
          "</div>" +
        "</div>" +
        '<div class="field unit-suffix" data-unit="㎡" data-ef="doors" style="margin-bottom:0"><label class="field-label">门窗总面积（选填，扣减墙面）</label>' +
          '<input type="number" class="input-plain" data-f="doors" value="' + r.doors + '" step="0.1" min="0" inputmode="decimal" placeholder="留空不扣减" />' +
          '<div class="field-err"></div>' +
        "</div>" +
        '<div class="field unit-suffix" data-unit="㎡" style="margin-bottom:8px"><label class="field-label">手填地面面积（异形/斜顶备用，填后覆盖长×宽）</label>' +
          '<input type="number" class="input-plain" data-f="floorManual" value="' + (r.floorManual || "") + '" step="0.1" min="0" inputmode="decimal" placeholder="选填" />' +
        "</div>" +
        '<div class="room-result">' +
          '<div class="room-pill"><div class="rp-label">地面面积</div><div class="rp-num">' + fmt(c.floor) + '<span> ㎡</span></div></div>' +
          '<div class="room-pill"><div class="rp-label">墙面面积</div><div class="rp-num">' + fmt(c.wall) + '<span> ㎡</span></div></div>' +
        "</div>" +
        '<div class="issue-group"><div class="issue-label">本房问题项（可多选）</div><div class="issue-chips">' + issueChips(r.issues || []) + "</div></div>" +
        '<div class="photo-group"><div class="photo-grid">' + photoThumbs(r) + '</div>' +
          '<button type="button" class="photo-add" data-photo-add>＋ 添加现场照片（每房最多3张）</button></div>' +
        '<details class="detail-fold"><summary>更多细部：门窗宽 / 梁柱 / 水电点位</summary>' +
          '<div class="size-grid">' +
            '<div class="field unit-suffix" data-unit="m" style="margin-bottom:8px"><label class="field-label">门宽</label><input type="text" class="input-plain" data-f="doorW" value="' + (r.doorW || "") + '" placeholder="如：0.9m" /></div>' +
            '<div class="field unit-suffix" data-unit="m" style="margin-bottom:8px"><label class="field-label">窗宽</label><input type="text" class="input-plain" data-f="winW" value="' + (r.winW || "") + '" placeholder="如：1.5m" /></div>' +
          "</div>" +
          '<div class="field" style="margin-bottom:8px"><label class="field-label">梁柱位置</label><input type="text" class="input-plain" data-f="beam" value="' + (r.beam || "") + '" placeholder="如：北墙靠东有横梁" /></div>' +
          '<div class="field" style="margin-bottom:0"><label class="field-label">给排水 / 电源点位</label><input type="text" class="input-plain" data-f="point" value="' + (r.point || "") + '" placeholder="如：下水在东南角，电表在门口" /></div>' +
        "</details>" +
        '<div class="field" style="margin-bottom:0;margin-top:12px"><label class="field-label">现场备注（梁柱/下水/拆除项等）</label>' +
          '<textarea class="input-plain" data-f="note" placeholder="如：北墙有横梁、厨房下水在角落、卫生间需重做防水">' + (r.note || "") + "</textarea>" +
        "</div>" +
      "</div>"
    );
  }

  function render() {
    listEl.innerHTML = state.data.rooms.map(roomCard).join("");
    bindRoomEvents();
    updateSummary();
  }

  function bindRoomEvents() {
    listEl.querySelectorAll(".room-card").forEach(function (card) {
      var id = card.getAttribute("data-id");
      var r = state.data.rooms.find(function (x) { return x.id === id; });
      if (!r) return;

      card.querySelectorAll("[data-f]").forEach(function (el) {
        var f = el.getAttribute("data-f");
        var handler = function () {
          r[f] = el.value;
          if (f === "name") {
            card.querySelector("[data-custom-field]").classList.toggle("hidden", r.name !== "自定义");
            card.querySelector(".room-name-title").innerText = roomDisplayName(r);
          }
          applyValidation(card, r);
          refreshPill(card, r);
          updateSummary();
          saveCurrent();
        };
        el.addEventListener("input", handler);
        el.addEventListener("change", handler);
      });

      card.querySelectorAll(".issue-chip").forEach(function (chip) {
        chip.addEventListener("click", function () {
          var k = chip.getAttribute("data-issue");
          r.issues = r.issues || [];
          var i = r.issues.indexOf(k);
          if (i >= 0) r.issues.splice(i, 1); else r.issues.push(k);
          chip.classList.toggle("on");
          saveCurrent();
        });
      });

      var addBtn = card.querySelector("[data-photo-add]");
      if (addBtn) addBtn.addEventListener("click", function () {
        if ((r.photos || []).length >= 3) { alert("每房最多3张照片"); return; }
        var inp = document.createElement("input");
        inp.type = "file"; inp.accept = "image/*";
        inp.onchange = function () {
          var f = inp.files[0];
          if (!f) return;
          compressImage(f, function (dataUrl) {
            r.photos = r.photos || []; r.photos.push(dataUrl);
            saveCurrent(); render();
          });
        };
        inp.click();
      });
      card.querySelectorAll("[data-photo-del]").forEach(function (b) {
        b.addEventListener("click", function () {
          var i = parseInt(b.getAttribute("data-photo-del"), 10);
          r.photos.splice(i, 1);
          saveCurrent(); render();
        });
      });

      var del = card.querySelector("[data-del]");
      del.addEventListener("click", function () {
        if (!confirm("删除这个房间？已填内容将移除。")) return;
        state.data.rooms = state.data.rooms.filter(function (x) { return x.id !== id; });
        saveCurrent(); render();
      });

      card.querySelectorAll("[data-move]").forEach(function (b) {
        b.addEventListener("click", function () {
          var dir = b.getAttribute("data-move");
          var idx = state.data.rooms.indexOf(r);
          var swap = dir === "up" ? idx - 1 : idx + 1;
          if (swap < 0 || swap >= state.data.rooms.length) return;
          var arr = state.data.rooms;
          var tmp = arr[idx]; arr[idx] = arr[swap]; arr[swap] = tmp;
          saveCurrent(); render();
        });
      });
    });
  }

  function applyValidation(card, r) {
    var errs = roomErrors(r);
    ["len","wid","height","doors"].forEach(function (f) {
      var wrap = card.querySelector('[data-ef="' + f + '"]');
      if (!wrap) return;
      var input = wrap.querySelector("input");
      var box = wrap.querySelector(".field-err");
      if (errs[f]) { input.classList.add("invalid"); box.textContent = errs[f]; box.classList.add("show"); }
      else { input.classList.remove("invalid"); box.classList.remove("show"); }
    });
  }

  function refreshPill(card, r) {
    var c = roomCalc(r);
    var pills = card.querySelectorAll(".room-pill .rp-num");
    if (pills[0]) pills[0].innerHTML = fmt(c.floor) + "<span> ㎡</span>";
    if (pills[1]) pills[1].innerHTML = fmt(c.wall) + "<span> ㎡</span>";
  }

  function validRooms() { return state.data.rooms.filter(isValidRoom); }
  function updateSummary() {
    var tf = 0, tw = 0;
    validRooms().forEach(function (r) { var c = roomCalc(r); tf += c.floor; tw += c.wall; });
    document.getElementById("sum-rooms").innerText = validRooms().length;
    document.getElementById("sum-floor").innerText = fmt(tf);
    document.getElementById("sum-wall").innerText = fmt(tw);
  }

  // ---------- 基本信息 ----------
  var BASE_FIELDS = { "cust-name": "name", "cust-addr": "addr", "cust-date": "date", "cust-layout": "layout", "cust-surveyor": "surveyor" };
  function fillBase() {
    Object.keys(BASE_FIELDS).forEach(function (id) {
      document.getElementById(id).value = state.data.base[BASE_FIELDS[id]] || "";
    });
    var note = document.getElementById("geo-note");
    if (state.data.base.geo) { note.textContent = "已取定位：" + state.data.base.geo; note.className = "geo-note ok"; }
    else { note.textContent = ""; note.className = "geo-note"; }
  }
  Object.keys(BASE_FIELDS).forEach(function (id) {
    document.getElementById(id).addEventListener("input", function () {
      state.data.base[BASE_FIELDS[id]] = this.value;
      saveCurrent();
    });
  });

  // 定位：先取坐标；填入 AMAP_KEY 后自动逆出中文地址（JSONP，纯前端直连高德）
  var AMAP_KEY = "43bd616d7649dbd0c0d728145d07d801"; // 高德「Web服务」Key，用于定位后逆出中文地址
  function fillAddressByGeo(lng, lat) {
    if (!AMAP_KEY) return;
    var note = document.getElementById("geo-note");
    var url = "https://restapi.amap.com/v3/geocode/regeo?key=" + encodeURIComponent(AMAP_KEY) +
      "&location=" + lng + "," + lat + "&radius=120&extensions=base&output=JSON";
    fetch(url)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var rg = data && data.regeocode;
        if (rg) {
          var parts = [];
          if (rg.formatted_address) parts.push(rg.formatted_address);
          if (rg.pois && rg.pois[0] && rg.pois[0].name) parts.push(rg.pois[0].name);
          var addr = parts.join(" · ");
          var addrInput = document.getElementById("cust-addr");
          if (addrInput && !addrInput.value.trim()) {
            addrInput.value = addr;
            addrInput.dispatchEvent(new Event("input", { bubbles: true }));
          }
          note.textContent = "已识别地址：" + addr; note.className = "geo-note ok";
        }
      })
      .catch(function () {});
  }
  document.getElementById("btn-locate").addEventListener("click", function () {
    var note = document.getElementById("geo-note");
    if (!navigator.geolocation) { note.textContent = "当前环境不支持定位，请手动填写地址"; note.className = "geo-note warn"; return; }
    note.textContent = "定位中…"; note.className = "geo-note";
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lng = pos.coords.longitude, lat = pos.coords.latitude;
      var g = lat.toFixed(6) + "," + lng.toFixed(6);
      state.data.base.geo = g; saveCurrent();
      note.textContent = "已取定位：" + g + "（小区/楼号请手动补填）"; note.className = "geo-note ok";
      fillAddressByGeo(lng, lat);
    }, function () {
      note.textContent = "定位未成功：请检查定位权限，或手动填写地址"; note.className = "geo-note warn";
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 });
  });

  // ---------- 添加房间 ----------
  document.getElementById("add-room").addEventListener("click", function () {
    state.data.rooms.push({ id: rid(), name: "主卧", custom: "", len: "", wid: "", height: "2.75", doors: "", note: "", issues: [], photos: [] });
    saveCurrent(); render();
    var cards = listEl.querySelectorAll(".room-card");
    var last = cards[cards.length - 1];
    if (last) last.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // ---------- 清空当前单 ----------
  document.getElementById("clear-all").addEventListener("click", function () {
    if (!confirm("清空当前单的房间和备注？（不会删除这个单）")) return;
    state.data.rooms = [];
    Object.keys(BASE_FIELDS).forEach(function (id) { document.getElementById(id).value = ""; });
    saveCurrent(); render();
  });

  // ---------- 多单：新建/历史/导出/导入 ----------
  function openHistory() {
    var box = document.getElementById("history-list");
    var idx = getIndex();
    if (!idx.length) { box.innerHTML = '<div class="history-empty">暂无历史单</div>'; }
    else {
      box.innerHTML = idx.map(function (m) {
        return '<div class="history-item"><div class="hi-main">' +
          '<div class="hi-title">' + escapeHtml(m.title) + "</div>" +
          '<div class="hi-meta">' + (m.date || "") + " · " + m.rooms + " 间已填</div></div>" +
          '<button type="button" class="hi-del" data-delitem="' + m.id + '">删除</button></div>';
      }).join("");
      box.querySelectorAll("[data-delitem]").forEach(function (b) {
        b.addEventListener("click", function (ev) {
          ev.stopPropagation();
          var did = b.getAttribute("data-delitem");
          if (!confirm("删除这个历史单？不可恢复。")) return;
          removeItem(did);
          openHistory();
        });
      });
      box.querySelectorAll(".history-item").forEach(function (row, i) {
        row.addEventListener("click", function () {
          loadItem(idx[i].id);
          document.getElementById("history-modal").classList.add("hidden");
        });
      });
    }
    document.getElementById("history-modal").classList.remove("hidden");
  }
  function removeItem(id) {
    localStorage.removeItem(itemKey(id));
    setIndex(getIndex().filter(function (x) { return x.id !== id; }));
    if (state.id === id) {
      var rest = getIndex();
      if (rest.length) loadItem(rest[0].id);
      else { state.id = rid(); state.data = blankItem(); saveCurrent(); render(); }
    }
  }

  document.getElementById("btn-new").addEventListener("click", function () {
    if (!confirm("新建一份空白量房单？当前单已自动保存。")) return;
    state.id = rid();
    state.data = blankItem();
    saveCurrent(); fillBase(); render();
  });
  document.getElementById("btn-history").addEventListener("click", openHistory);
  document.getElementById("history-close").addEventListener("click", function () { document.getElementById("history-modal").classList.add("hidden"); });
  document.getElementById("history-cancel").addEventListener("click", function () { document.getElementById("history-modal").classList.add("hidden"); });

  // 备份导出：全部单
  document.getElementById("btn-export").addEventListener("click", function () {
    var out = { app: "measure-note", version: 1, exportedAt: new Date().toISOString(), items: [] };
    getIndex().forEach(function (m) {
      var d = readLS(itemKey(m.id));
      if (d) out.items.push(d);
    });
    var blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "量房记录备份-" + nowISO() + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // 导入备份
  var importFile = document.getElementById("import-file");
  document.getElementById("btn-import").addEventListener("click", function () { importFile.click(); });
  importFile.addEventListener("change", function () {
    var f = importFile.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        var items = Array.isArray(data) ? data : data.items;
        if (!Array.isArray(items)) throw new Error("格式不对");
        var idx = getIndex();
        var added = 0;
        items.forEach(function (d) {
          if (!d || !d.base) return;
          var nid = rid();
          writeLS(itemKey(nid), d);
          idx.push({ id: nid, title: d.base.name || d.base.addr || "导入单", date: d.base.date || "", rooms: (d.rooms || []).filter(isValidRoom).length });
          added++;
        });
        setIndex(idx);
        alert("已导入 " + added + " 份量房单，可在「历史单」查看。");
      } catch (e) { alert("导入失败：文件格式无法识别。"); }
      importFile.value = "";
    };
    reader.readAsText(f, "utf-8");
  });

  function escapeHtml(s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]; }); }

  // ---------- 生成图片 ----------
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function wrapText(ctx, text, maxW) {
    if (!text) return [];
    var lines = [], cur = "";
    for (var i = 0; i < text.length; i++) {
      if (ctx.measureText(cur + text[i]).width > maxW && cur) { lines.push(cur); cur = text[i]; }
      else cur += text[i];
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function issueText(issues) {
    return (issues || []).map(function (k) {
      var it = ISSUES.find(function (x) { return x.k === k; });
      return it ? it.t : "";
    }).filter(Boolean).join("、");
  }

  document.getElementById("gen-img").addEventListener("click", function () {
    var rooms = validRooms();
    var W = 750, pad = 28;
    // 收集并预载全部现场照片
    var photoSrcs = [];
    rooms.forEach(function (r) { (r.photos || []).forEach(function (s) { if (photoSrcs.indexOf(s) < 0) photoSrcs.push(s); }); });
    var imgs = {}, loaded = 0, total = photoSrcs.length;

    function draw() {
      var meas = document.createElement("canvas").getContext("2d");
      var H = 360;
      rooms.forEach(function (r) {
        var n = wrapText(meas, r.note || "", W - pad * 2 - 70);
        var iss = issueText(r.issues);
        if (iss) n = n.concat("问题：" + iss);
        H += 100 + n.length * 26 + ((r.photos || []).length ? 96 : 0);
      });
      H += 210;

      var cv = document.createElement("canvas");
      cv.width = W * 2; cv.height = H * 2;
      var ctx = cv.getContext("2d");
      ctx.scale(2, 2);
      ctx.textBaseline = "middle";

      ctx.fillStyle = "#f7f3ee"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#e8552f"; ctx.fillRect(0, 0, W, 140);
      ctx.fillStyle = "#fff"; ctx.textAlign = "center";
      ctx.font = "bold 36px PingFang SC, Microsoft YaHei, sans-serif";
      ctx.fillText("现场量房记录单", W / 2, 58);
      ctx.font = "19px PingFang SC, Microsoft YaHei, sans-serif";
      ctx.fillText("西安王师傅装修 · 旧房翻新 · 闭口报价0增项", W / 2, 102);

      var y = 184;
      ctx.textAlign = "left";
      ctx.font = "19px PingFang SC, Microsoft YaHei, sans-serif";
      var dt = (state.data.base.date || "—").replace("T", " ");
      var info = [
        "客户：" + (state.data.base.name || "—"),
        "地址：" + (state.data.base.addr || "—"),
        "日期时间：" + dt + "    户型：" + (state.data.base.layout || "—"),
        "量房人：" + (state.data.base.surveyor || "—")
      ];
      info.forEach(function (t) { ctx.fillStyle = "#5a5048"; ctx.fillText(t, pad, y); y += 32; });
      y += 14;

      rooms.forEach(function (r) {
        var c = roomCalc(r);
        var noteLines = wrapText(ctx, r.note || "", W - pad * 2 - 70);
        var iss = issueText(r.issues);
        if (iss) noteLines = noteLines.concat("问题：" + iss);
        var photoN = (r.photos || []).length;
        var blockH = 92 + noteLines.length * 26 + (photoN ? 96 : 0);
        ctx.fillStyle = "#ffffff"; rr(ctx, pad, y, W - pad * 2, blockH, 14); ctx.fill();

        ctx.fillStyle = "#e8552f"; ctx.font = "bold 24px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(roomDisplayName(r), pad + 20, y + 30);
        ctx.textAlign = "right";
        ctx.fillStyle = "#2b2b2b"; ctx.font = "bold 22px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText("地面 " + fmt(c.floor) + "㎡", W - pad - 20, y + 28);
        var dim = "";
        if (num(r.len) && num(r.wid)) dim = fmt(r.len) + "×" + fmt(r.wid) + "m";
        if (dim) { ctx.textAlign = "left"; ctx.fillStyle = "#8a8078"; ctx.font = "17px PingFang SC, Microsoft YaHei, sans-serif"; ctx.fillText(dim, pad + 20, y + 62); }
        ctx.textAlign = "right";
        ctx.fillStyle = "#d97a3a"; ctx.font = "bold 20px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText("墙面 " + fmt(c.wall) + "㎡", W - pad - 20, y + 62);

        if (noteLines.length) {
          ctx.textAlign = "left";
          noteLines.forEach(function (ln, i) {
            var isIssue = ln.indexOf("问题：") === 0;
            ctx.font = "17px PingFang SC, Microsoft YaHei, sans-serif";
            ctx.fillStyle = isIssue ? "#b0431f" : "#7a726c";
            ctx.fillText((i === 0 && !isIssue ? "· " : "") + ln, pad + 20, y + 96 + i * 26);
          });
        }

        // 现场照片缩略图
        if (photoN) {
          var photoY = y + 96 + noteLines.length * 26 + 8;
          r.photos.forEach(function (src, pi) {
            var im = imgs[src];
            if (!im) return;
            var px = pad + 20 + pi * 132;
            ctx.save();
            rr(ctx, px, photoY, 120, 84, 8); ctx.clip();
            ctx.drawImage(im, px, photoY, 120, 84);
            ctx.restore();
            ctx.strokeStyle = "#e2dcd4"; ctx.lineWidth = 1;
            rr(ctx, px, photoY, 120, 84, 8); ctx.stroke();
          });
        }
        y += blockH + 16;
      });

      var tf = 0, tw = 0;
      rooms.forEach(function (r) { var cc = roomCalc(r); tf += cc.floor; tw += cc.wall; });
      ctx.fillStyle = "#efe7dd"; rr(ctx, pad, y, W - pad * 2, 64, 12); ctx.fill();
      ctx.textAlign = "center";
      ctx.fillStyle = "#5a5048"; ctx.font = "bold 20px PingFang SC, Microsoft YaHei, sans-serif";
      ctx.fillText("共 " + rooms.length + " 间 · 地面合计 " + fmt(tf) + "㎡ · 墙面合计 " + fmt(tw) + "㎡", W / 2, y + 32);
      y += 116;

      ctx.textAlign = "center";
      ctx.fillStyle = "#9a9088"; ctx.font = "17px PingFang SC, Microsoft YaHei, sans-serif";
      ctx.fillText("本单为现场量房记录，正式报价以闭口清单为准", W / 2, y);
      ctx.fillStyle = "#e8552f"; ctx.font = "bold 23px PingFang SC, Microsoft YaHei, sans-serif";
      ctx.fillText("西安本地旧房翻新 · 免费上门量房", W / 2, y + 42);

      var url = cv.toDataURL("image/png");
      document.getElementById("img-preview").src = url;
      document.getElementById("img-download").href = url;
      document.getElementById("img-modal").classList.remove("hidden");
    }

    if (!total) { draw(); return; }
    photoSrcs.forEach(function (src) {
      var im = new Image();
      im.onload = function () { imgs[src] = im; loaded++; if (loaded === total) draw(); };
      im.onerror = function () { loaded++; if (loaded === total) draw(); };
      im.src = src;
    });
  });

  document.getElementById("img-close").addEventListener("click", function () { document.getElementById("img-modal").classList.add("hidden"); });
  document.getElementById("img-cancel").addEventListener("click", function () { document.getElementById("img-modal").classList.add("hidden"); });

  // ---------- 文字清单：复制 / A4打印 ----------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m];
    });
  }
  function buildTextList() {
    var rooms = validRooms();
    var b = state.data.base, lines = [];
    lines.push("【现场量房记录单】");
    lines.push("客户：" + (b.name || "—"));
    lines.push("地址：" + (b.addr || "—"));
    lines.push("日期时间：" + (b.date || "—").replace("T", " "));
    lines.push("户型：" + (b.layout || "—") + "    量房人：" + (b.surveyor || "—"));
    lines.push("");
    var tf = 0, tw = 0;
    rooms.forEach(function (r) {
      var c = roomCalc(r); tf += c.floor; tw += c.wall;
      lines.push("【" + roomDisplayName(r) + "】");
      var dim = [];
      if (num(r.len) && num(r.wid)) dim.push(fmt(r.len) + "×" + fmt(r.wid) + "m");
      if (num(r.height)) dim.push("层高" + fmt(r.height) + "m");
      if (dim.length) lines.push("尺寸：" + dim.join("，"));
      lines.push("地面：" + fmt(c.floor) + "㎡    墙面：" + fmt(c.wall) + "㎡");
      if (r.doorW || r.winW) lines.push("门宽：" + (r.doorW || "—") + "    窗宽：" + (r.winW || "—"));
      if (r.beam) lines.push("梁柱位置：" + r.beam);
      if (r.point) lines.push("水电点位：" + r.point);
      var iss = issueText(r.issues);
      if (iss) lines.push("问题：" + iss);
      if (r.note) lines.push("备注：" + r.note);
      lines.push("");
    });
    lines.push("合计：共 " + rooms.length + " 间 · 地面 " + fmt(tf) + "㎡ · 墙面 " + fmt(tw) + "㎡");
    return lines.join("\n");
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }
  document.getElementById("btn-copy").addEventListener("click", function () {
    var text = buildTextList();
    function done() { alert("文字清单已复制，可直接粘贴到微信 / 短信 / 备忘录"); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  });
  document.getElementById("btn-print").addEventListener("click", function () {
    var rooms = validRooms();
    var b = state.data.base;
    var html = '<div class="print-doc"><h1>现场量房记录单</h1>';
    html += '<p>客户：' + esc(b.name) + '　地址：' + esc(b.addr) + '</p>';
    html += '<p>日期时间：' + esc((b.date || "—").replace("T", " ")) + '　户型：' + esc(b.layout) + '　量房人：' + esc(b.surveyor) + '</p><hr/>';
    rooms.forEach(function (r) {
      var c = roomCalc(r);
      html += '<h2>' + esc(roomDisplayName(r)) + '</h2>';
      var dim = [];
      if (num(r.len) && num(r.wid)) dim.push(fmt(r.len) + "×" + fmt(r.wid) + "m");
      if (num(r.height)) dim.push("层高" + fmt(r.height) + "m");
      if (dim.length) html += '<p>尺寸：' + dim.join("，") + '</p>';
      html += '<p>地面：' + fmt(c.floor) + '㎡　墙面：' + fmt(c.wall) + '㎡</p>';
      if (r.doorW || r.winW) html += '<p>门宽：' + esc(r.doorW || "—") + '　窗宽：' + esc(r.winW || "—") + '</p>';
      if (r.beam) html += '<p>梁柱位置：' + esc(r.beam) + '</p>';
      if (r.point) html += '<p>水电点位：' + esc(r.point) + '</p>';
      var iss = issueText(r.issues);
      if (iss) html += '<p class="issue">问题：' + esc(iss) + '</p>';
      if (r.note) html += '<p>备注：' + esc(r.note) + '</p>';
    });
    var tf = 0, tw = 0;
    rooms.forEach(function (r) { var cc = roomCalc(r); tf += cc.floor; tw += cc.wall; });
    html += '<hr/><p><b>合计：共 ' + rooms.length + ' 间 · 地面 ' + fmt(tf) + '㎡ · 墙面 ' + fmt(tw) + '㎡</b></p>';
    html += '<p class="foot">本单为现场量房记录，正式报价以闭口清单为准 · 西安本地旧房翻新 · 免费上门量房</p></div>';
    document.getElementById("print-area").innerHTML = html;
    window.print();
  });

  // ---------- 启动 ----------
  ensureSeed();
  fillBase();
  render();
})();
