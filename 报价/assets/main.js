(function () {
  "use strict";

  var viewForm = document.getElementById("view-form");
  var viewResult = document.getElementById("view-result");
  var resultRange = document.getElementById("result-range");
  var resultMid = document.getElementById("result-mid");
  var halfRange = document.getElementById("half-range");
  var detailList = document.getElementById("detail-list");
  var summaryBar = document.getElementById("summary-bar");
  var calcBtn = document.getElementById("calc-btn");
  var backBtn = document.getElementById("back-btn");

  var scopeCards = document.getElementById("scope-cards");
  var wholePanel = document.getElementById("whole-panel");
  var localPanel = document.getElementById("local-panel");
  var lcDims = document.getElementById("lc-dims");

  // ---- 状态 ----
  var scope = null;
  var whHouse = "old";
  var whMode = "full";
  var whGrade = "mid";
  var whInput = "build"; // build=按建筑面积 / detail=按空间面积精算
  var lcMode = "full";
  var lcGrade = "mid";
  var lcSpaces = {};

  // 全包主材档次系数（全包=半包 × 系数）
  var GRADE = {
    eco: { l: 1.5, h: 1.7, label: "经济实用" },
    mid: { l: 1.8, h: 2.0, label: "中档品质" },
    lux: { l: 2.1, h: 2.3, label: "高档用材" }
  };

  function wan(v) { return Math.round(v / 1000) / 10; }
  function num(v) { v = parseFloat(v); return isNaN(v) ? 0 : v; }

  // 通用单选 chip
  function bindSingle(groupId, setter) {
    var group = document.getElementById(groupId);
    group.addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest(".chip") : null;
      if (!btn) return;
      setter(btn.getAttribute("data-key"));
      var chips = group.querySelectorAll(".chip");
      for (var i = 0; i < chips.length; i++) chips[i].classList.remove("chip-on");
      btn.classList.add("chip-on");
    });
  }

  bindSingle("wh-house-group", function (k) { whHouse = k; });
  bindSingle("wh-mode-group", function (k) { whMode = k; });
  bindSingle("wh-grade-group", function (k) { whGrade = k; });
  bindSingle("lc-mode-group", function (k) { lcMode = k; });
  bindSingle("lc-grade-group", function (k) { lcGrade = k; });

  // 整体面积录入方式切换（二选一）
  bindSingle("wh-input-group", function (k) {
    whInput = k;
    document.getElementById("wh-build-block").classList.toggle("hidden", k !== "build");
    document.getElementById("wh-detail-block").classList.toggle("hidden", k !== "detail");
  });

  // 步进
  function bindStepper(minusId, plusId, inputId, min, max, fallback) {
    var minus = document.getElementById(minusId);
    var plus = document.getElementById(plusId);
    var input = document.getElementById(inputId);
    function clamp() {
      var v = parseInt(input.value, 10);
      if (isNaN(v)) v = fallback;
      if (v < min) v = min;
      if (v > max) v = max;
      input.value = v;
      return v;
    }
    minus.addEventListener("click", function () { input.value = clamp() - 1; clamp(); });
    plus.addEventListener("click", function () { input.value = clamp() + 1; clamp(); });
    input.addEventListener("blur", clamp);
  }
  bindStepper("wh-area-minus", "wh-area-plus", "wh-area", 20, 300, 80);
  bindStepper("wh-bath-minus", "wh-bath-plus", "wh-bath-count", 1, 3, 1);

  // ---- 范围大卡 ----
  scopeCards.addEventListener("click", function (e) {
    var card = e.target.closest ? e.target.closest(".scope-card") : null;
    if (!card) return;
    scope = card.getAttribute("data-scope");
    var cards = scopeCards.querySelectorAll(".scope-card");
    for (var i = 0; i < cards.length; i++) cards[i].classList.remove("scope-on");
    card.classList.add("scope-on");
    wholePanel.classList.toggle("hidden", scope !== "whole");
    localPanel.classList.toggle("hidden", scope !== "local");
  });

  // ---- 局部空间 & 面积输入卡 ----
  var SPACE_LABEL = {
    kitchen: "厨房改造",
    bath: "卫生间改造",
    wall: "墙面翻新",
    floor: "地面铺砖"
  };
  var SPACE_AREA_HINT = {
    kitchen: "填厨房面积（㎡）",
    bath: "填卫生间面积（㎡）",
    wall: "填需翻新的墙+顶面面积（㎡）",
    floor: "填需铺砖的地面面积（㎡）"
  };

  function areaCardHtml(key) {
    var card = document.createElement("div");
    card.className = "dim-card";
    card.id = "area-card-" + key;

    var h = document.createElement("div");
    h.className = "dim-card-title";
    h.textContent = SPACE_LABEL[key] + " · " + SPACE_AREA_HINT[key];
    card.appendChild(h);

    var input = document.createElement("input");
    input.className = "dim-input area-input";
    input.type = "number";
    input.min = "0";
    input.step = "0.1";
    input.placeholder = "面积（㎡）";
    input.inputMode = "numeric";
    input.id = "area-" + key;
    card.appendChild(input);
    return card;
  }

  function renderDims() {
    var all = ["kitchen", "bath", "wall", "floor"];
    for (var i = 0; i < all.length; i++) {
      var k = all[i];
      var el = document.getElementById("area-card-" + k);
      if (el && !lcSpaces[k]) el.parentNode.removeChild(el);
    }
    var order = ["kitchen", "bath", "wall", "floor"];
    for (var j = 0; j < order.length; j++) {
      var ok = order[j];
      if (lcSpaces[ok] && !document.getElementById("area-card-" + ok)) {
        lcDims.appendChild(areaCardHtml(ok));
      }
    }
  }

  var lcSpaceGroup = document.getElementById("lc-space-group");
  lcSpaceGroup.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest(".chip") : null;
    if (!btn) return;
    var key = btn.getAttribute("data-key");
    if (lcSpaces[key]) { delete lcSpaces[key]; btn.classList.remove("chip-on"); }
    else { lcSpaces[key] = true; btn.classList.add("chip-on"); }
    renderDims();
  });

  // ---- 计算 ----
  function fmtAmt(v) {
    if (v < 10000) return Math.round(v) + "元";
    return wan(v) + "万";
  }
  function fmtRow(label, low, high, note) {
    return label + "：约" + fmtAmt(low) + "–" + fmtAmt(high) + "（" + note + "）";
  }

  // 整体-建面整包
  function calcWholeBuild(bathCount) {
    var raw = document.getElementById("wh-area").value;
    var area = num(raw);
    if (!raw || area <= 0) { alert("请填写房屋建筑面积"); return null; }
    var low, high, rows = [];
    if (whHouse === "old") { low = area * 720; high = area * 950; }
    else { low = area * 620; high = area * 820; }
    rows.push(fmtRow("整体装修整包", low, high,
      "含1厨1卫、墙顶、地面、水电" + (whHouse === "old" ? "及拆除清运" : "，新房无拆除")));
    if (bathCount > 1) {
      var extra = bathCount - 1;
      var bl = extra * 5500, bh = extra * 9000;
      low += bl; high += bh;
      rows.push(fmtRow("额外卫生间×" + extra, bl, bh, "防水、铺贴、包管、吊顶（高2.6m）"));
    }
    return { low: low, high: high, rows: rows };
  }

  // 整体-空间面积精算分项
  function calcWholeDetail(bathCount) {
    var k = num(document.getElementById("wh-kitchen").value);
    var b = num(document.getElementById("wh-bath").value);
    var live = num(document.getElementById("wh-living").value);
    var bal = num(document.getElementById("wh-balcony").value);
    if (k + b + live + bal <= 0) { alert("请至少填写一个空间面积"); return null; }

    var low = 0, high = 0, rows = [];
    if (live > 0) {
      var paint = live * 3.0;
      var pl = whHouse === "old" ? paint * 58 : paint * 48;
      var ph = whHouse === "old" ? paint * 72 : paint * 58;
      low += pl; high += ph;
      rows.push(fmtRow("客厅卧室墙顶刷漆", pl, ph, whHouse === "old" ? "含铲墙皮，腻子+立邦漆" : "腻子+立邦漆"));
    }
    if (k > 0) {
      var kl = k * 300 + 1500, kh = k * 480 + 2500;
      low += kl; high += kh;
      rows.push(fmtRow("厨房改造", kl, kh, "铺贴、防水、包管、铝扣板吊顶（高2.6m）"));
    }
    if (b > 0) {
      var bl2 = b * 250 * bathCount + 2500, bh2 = b * 400 * bathCount + 3500;
      low += bl2; high += bh2;
      rows.push(fmtRow("卫生间改造×" + bathCount, bl2, bh2, "雨虹防水、铺贴、包管、吊顶（高2.6m）"));
    }
    if (live + bal > 0) {
      var fl = (live + bal) * 62, fh = (live + bal) * 96;
      low += fl; high += fh;
      rows.push(fmtRow("地面铺砖", fl, fh, "海螺水泥铺贴，62–96元/㎡"));
    }
    var allArea = k + b + live + bal;
    var wl = allArea * 80, wh = allArea * 120;
    low += wl; high += wh;
    rows.push(fmtRow("水电改造", wl, wh, "津成线、日丰管，80–120元/㎡"));
    if (whHouse === "old") {
      low += 2000; high += 4500;
      rows.push(fmtRow("旧房拆除清运", 2000, 4500, "铲墙皮、袋装下楼、垃圾清运"));
    }
    return { low: low, high: high, rows: rows };
  }

  // 局部（直接填面积㎡）
  function calcLocal() {
    var keys = Object.keys(lcSpaces);
    if (keys.length === 0) { alert("请先选择至少一个要翻新的空间"); return null; }
    var need = ["kitchen", "bath", "wall", "floor"];
    for (var i = 0; i < need.length; i++) {
      var kk = need[i];
      if (lcSpaces[kk]) {
        var el = document.getElementById("area-" + kk);
        if (!el || num(el.value) <= 0) {
          alert("请填写「" + SPACE_LABEL[kk] + "」的面积");
          return null;
        }
      }
    }

    var low = 0, high = 0, rows = [];
    if (lcSpaces.kitchen) {
      var s = num(document.getElementById("area-kitchen").value);
      var kl = s * 300 + 1500, kh = s * 480 + 2500;
      low += kl; high += kh;
      rows.push(fmtRow("厨房改造", kl, kh, "铺贴、防水、包管、铝扣板吊顶（高2.6m）"));
      // 厨房拆除：拆橱柜300 + 旧砖45元/㎡ + 吊顶200 + 清运1000 + 局部保护500
      var kd = 300 + s * 45 + 200 + 1000 + 500;
      low += kd; high += kd;
      rows.push(fmtRow("厨房拆除", kd, kd, "拆橱柜300、旧砖45元/㎡、吊顶200、清运1000、局部保护500"));
    }
    if (lcSpaces.bath) {
      var sb = num(document.getElementById("area-bath").value);
      var bl2 = sb * 250 + 2500, bh2 = sb * 400 + 3500;
      low += bl2; high += bh2;
      rows.push(fmtRow("卫生间改造", bl2, bh2, "雨虹防水、铺贴、包管、吊顶（高2.6m）"));
      // 卫生间拆除：拆洁具300 + 旧砖45元/㎡ + 防水500 + 吊顶200 + 清运1000 + 局部保护500
      var bd = 300 + sb * 45 + 500 + 200 + 1000 + 500;
      low += bd; high += bd;
      rows.push(fmtRow("卫生间拆除", bd, bd, "拆洁具300、旧砖45元/㎡、防水500、吊顶200、清运1000、局部保护500"));
    }
    if (lcSpaces.wall) {
      var pw = num(document.getElementById("area-wall").value);
      var wl = pw * 58, wh2 = pw * 72;
      low += wl; high += wh2;
      rows.push(fmtRow("墙面翻新", wl, wh2, "铲除旧皮、局部挂网、贴阴阳角条、批腻子2-3遍、打磨、乳胶漆3遍"));
    }
    if (lcSpaces.floor) {
      var sf = num(document.getElementById("area-floor").value);
      var fl = sf * 62, fh = sf * 96;
      low += fl; high += fh;
      rows.push(fmtRow("地面铺砖", fl, fh, "海螺水泥铺贴，62–96元/㎡"));
      // 地面拆旧：旧砖45元/㎡（木地板25元/㎡）+ 清运1000
      var fd = sf * 45 + 1000;
      low += fd; high += fd;
      rows.push(fmtRow("地面拆旧", fd, fd, "拆旧砖45元/㎡（木地板25元/㎡）、清运1000"));
    }

    // 管理费：施工+拆除工程总价的5%
    var mgL = Math.round(low * 0.05), mgH = Math.round(high * 0.05);
    low += mgL; high += mgH;
    rows.push(fmtRow("管理费", mgL, mgH, "工程总价5%"));

    return { low: low, high: high, rows: rows };
  }

  function compute() {
    var bathCount = Math.max(1, Math.min(3, parseInt(num(document.getElementById("wh-bath-count").value), 10) || 1));
    var res = null;
    if (scope === "whole") {
      res = whInput === "detail" ? calcWholeDetail(bathCount) : calcWholeBuild(bathCount);
    } else if (scope === "local") {
      res = calcLocal();
    } else {
      alert("请先选择翻新范围：整体装修或局部翻新");
      return;
    }
    if (!res) return;

    var halfLow = Math.round(res.low), halfHigh = Math.round(res.high);
    // 主卡：全包（含主材）= 半包 × 所选主材档次系数
    var gradeKey = scope === "local" ? lcGrade : whGrade;
    var g = GRADE[gradeKey] || GRADE.mid;
    var fullLow = Math.round(halfLow * g.l), fullHigh = Math.round(halfHigh * g.h);

    document.getElementById("result-label").textContent = "全包参考区间（含主材 · " + g.label + "）";
    resultRange.textContent = wan(fullLow) + "万 ~ " + wan(fullHigh) + "万";
    resultMid.textContent = "参考中值约 " + wan((fullLow + fullHigh) / 2) + " 万，结果仅供参考，以现场核算为准";
    halfRange.textContent = wan(halfLow) + "万 ~ " + wan(halfHigh) + "万";

    detailList.innerHTML = "";
    res.rows.forEach(function (r) {
      var li = document.createElement("li");
      li.textContent = r;
      detailList.appendChild(li);
    });

    // 所选条件摘要
    var summary = "";
    var modeTxt = (scope === "local" ? lcMode : whMode) === "full" ? "全包" : "半包";
    if (scope === "whole") {
      var houseTxt = whHouse === "old" ? "旧房" : "新房";
      if (whInput === "build") {
        summary = "整体装修 · " + houseTxt + " · " + modeTxt + " · " + g.label + " · " + num(document.getElementById("wh-area").value) + "㎡ · " + bathCount + "卫";
      } else {
        summary = "整体装修 · " + houseTxt + " · " + modeTxt + " · " + g.label + " · 按空间面积精算 · " + bathCount + "卫";
      }
    } else {
      var names = Object.keys(lcSpaces).map(function (k) { return SPACE_LABEL[k]; }).join("、");
      summary = "局部翻新 · " + modeTxt + " · " + g.label + " · 已选：" + names;
    }
    summaryBar.textContent = summary;
    summaryBar.classList.remove("hidden");

    viewForm.classList.add("hidden");
    viewResult.classList.remove("hidden");
    document.getElementById("cta-bar").classList.add("hidden");
    window.scrollTo(0, 0);
  }

  calcBtn.addEventListener("click", compute);
  backBtn.addEventListener("click", function () {
    viewResult.classList.add("hidden");
    viewForm.classList.remove("hidden");
    window.scrollTo(0, 0);
    document.getElementById("cta-bar").classList.add("hidden");
  });

  // 底部固定 CTA 条
  var ctaBar = document.getElementById("cta-bar");
  var ctaBarBtn = document.getElementById("cta-bar-btn");
  ctaBarBtn.addEventListener("click", compute);
  // 选了范围后显示固定条
  scopeCards.addEventListener("click", function () {
    ctaBar.classList.remove("hidden");
  });
})();
