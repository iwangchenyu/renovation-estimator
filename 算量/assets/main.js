// 材料用量计算器 —— 纯前端估算，结果为采购参考
(function () {
  "use strict";

  const formView = document.getElementById("view-form");
  const resultView = document.getElementById("view-result");
  const ctaBar = document.getElementById("cta-bar");
  ctaBar.classList.remove("hidden");

  let mode = "whole";
  let localSpace = "kitchen";
  let lay = "straight";      // straight 正铺 / diagonal 斜铺
  let paintPack = "18";      // 18L / 5L

  // 瓷砖规格：单片面积㎡、常见每箱片数（以商家包装为准）、正铺损耗ws
  const TILE = {
    "400x400":  { area: 0.16,   box: 4,  label: "400×400",   ws: 0.06 },
    "600x600":  { area: 0.36,   box: 4,  label: "600×600",   ws: 0.06 },
    "800x800":  { area: 0.64,   box: 3,  label: "800×800",   ws: 0.06 },
    "400x800":  { area: 0.32,   box: 3,  label: "400×800",   ws: 0.08 },
    "600x1200": { area: 0.72,   box: 2,  label: "600×1200",  ws: 0.08 },
    "750x1500": { area: 1.125,  box: 2,  label: "750×1500",  ws: 0.08 },
    "300x300":  { area: 0.09,   box: 15, label: "300×300",   ws: 0.05 },
    "300x600":  { area: 0.18,   box: 8,  label: "300×600",   ws: 0.05 },
  };

  // 参数区按整体/局部空间显隐（keep=true 时不强制重置默认规格/桶型，用于回填记忆）
  function applyParam(keep) {
    const show = { lay: true, floortile: true, walltile: true, paint: true };
    if (mode === "local") {
      if (localSpace === "wall") {
        show.lay = show.floortile = show.walltile = false; show.paint = true;
        if (!keep) selectPaintPack("5");
      } else if (localSpace === "floor") {
        show.lay = show.floortile = true; show.walltile = show.paint = false;
        if (!keep) selectFloorTile("400x400");
      } else { // kitchen / bath
        show.lay = show.floortile = show.walltile = true; show.paint = false;
        if (!keep) selectFloorTile("400x400");
      }
    } else {
      if (!keep) { selectPaintPack("18"); selectFloorTile("800x800"); }
    }
    document.getElementById("f-lay").classList.toggle("hidden", !show.lay);
    document.getElementById("f-floortile").classList.toggle("hidden", !show.floortile);
    document.getElementById("f-walltile").classList.toggle("hidden", !show.walltile);
    document.getElementById("f-paint").classList.toggle("hidden", !show.paint);
  }
  function selectFloorTile(key) {
    const s = document.getElementById("floor-tile");
    if ([...s.options].some((o) => o.value === key)) s.value = key;
  }
  function selectPaintPack(key) {
    paintPack = key;
    document.querySelectorAll("#paint-pack-group .chip").forEach((c) =>
      c.classList.toggle("chip-on", c.dataset.key === key)
    );
  }

  // ---- 本地记忆：自动带上次填写的面积与选择 ----
  const LS_KEY = "mcalc-state";
  function fieldVal(id) { const el = document.getElementById(id); return el ? el.value : ""; }
  function setField(id, v) { const el = document.getElementById(id); if (el && v !== "" && v != null) el.value = v; }
  function saveState() {
    const s = {
      mode, localSpace, lay,
      area: fieldVal("area"), bathCount: fieldVal("bath-count"),
      kwFloor: fieldVal("kw-floor"), kwWall: fieldVal("kw-wall"),
      lFloor: fieldVal("l-floor"), lWall: fieldVal("l-wall"),
      floorTile: fieldVal("floor-tile"), wallTile: fieldVal("wall-tile"),
    };
    try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch (e) {}
  }
  function loadState() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(LS_KEY)); } catch (e) {}
    if (!s) { applyParam(false); return; }
    mode = s.mode === "local" ? "local" : "whole";
    localSpace = s.localSpace || "kitchen";
    lay = s.lay === "diagonal" ? "diagonal" : "straight";
    document.querySelectorAll(".scope-card").forEach((c) => c.classList.toggle("scope-on", c.dataset.mode === mode));
    document.getElementById("whole-panel").classList.toggle("hidden", mode !== "whole");
    document.getElementById("local-panel").classList.toggle("hidden", mode !== "local");
    document.querySelectorAll("#local-space-group .chip").forEach((c) => c.classList.toggle("chip-on", c.dataset.key === localSpace));
    const cfg = spaceCfg[localSpace];
    document.getElementById("lfloor-field").classList.toggle("hidden", !cfg.floor);
    document.getElementById("lwall-field").classList.toggle("hidden", !cfg.wall);
    if (cfg.wall) document.getElementById("lwall-label").innerText = cfg.wallLabel;
    document.querySelectorAll("#lay-group .chip").forEach((c) => c.classList.toggle("chip-on", c.dataset.key === lay));
    setField("area", s.area); setField("bath-count", s.bathCount);
    setField("kw-floor", s.kwFloor); setField("kw-wall", s.kwWall);
    setField("l-floor", s.lFloor); setField("l-wall", s.lWall);
    applyParam(true);
    // applyParam 不重置后，恢复用户上次选择的规格
    setField("floor-tile", s.floorTile); setField("wall-tile", s.wallTile);
  }

  // ---- 模式切换 ----
  document.querySelectorAll(".scope-card").forEach((card) => {
    card.addEventListener("click", () => {
      document.querySelectorAll(".scope-card").forEach((c) => c.classList.remove("scope-on"));
      card.classList.add("scope-on");
      mode = card.dataset.mode;
      document.getElementById("whole-panel").classList.toggle("hidden", mode !== "whole");
      document.getElementById("local-panel").classList.toggle("hidden", mode !== "local");
      applyParam();
    });
  });

  // ---- 局部空间单选 + 字段显隐 ----
  const spaceCfg = {
    kitchen: { floor: true, wall: true, wallLabel: "墙面展开面积（㎡，橱柜背后可少算）" },
    bath:    { floor: true, wall: true, wallLabel: "墙面展开面积（㎡，含1.8m上翻墙面）" },
    wall:    { floor: false, wall: true, wallLabel: "墙面面积（㎡，已扣15%门窗）" },
    floor:   { floor: true, wall: false, wallLabel: "" },
  };
  document.getElementById("local-space-group").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    document.querySelectorAll("#local-space-group .chip").forEach((c) => c.classList.remove("chip-on"));
    chip.classList.add("chip-on");
    localSpace = chip.dataset.key;
    const cfg = spaceCfg[localSpace];
    document.getElementById("lfloor-field").classList.toggle("hidden", !cfg.floor);
    document.getElementById("lwall-field").classList.toggle("hidden", !cfg.wall);
    if (cfg.wall) document.getElementById("lwall-label").innerText = cfg.wallLabel;
    applyParam();
  });

  // ---- 铺贴方式单选 ----
  document.getElementById("lay-group").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    document.querySelectorAll("#lay-group .chip").forEach((c) => c.classList.remove("chip-on"));
    chip.classList.add("chip-on");
    lay = chip.dataset.key;
  });

  // ---- 乳胶漆桶型单选 ----
  document.getElementById("paint-pack-group").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    document.querySelectorAll("#paint-pack-group .chip").forEach((c) => c.classList.remove("chip-on"));
    chip.classList.add("chip-on");
    paintPack = chip.dataset.key;
  });

  // ---- 步进器 ----
  function bindStepper(minusId, plusId, inputId, min, max, step) {
    const input = document.getElementById(inputId);
    document.getElementById(minusId).addEventListener("click", () => {
      let v = parseFloat(input.value) || min;
      input.value = Math.max(min, +(v - step).toFixed(1));
    });
    document.getElementById(plusId).addEventListener("click", () => {
      let v = parseFloat(input.value) || min;
      input.value = Math.min(max, +(v + step).toFixed(1));
    });
    input.addEventListener("blur", () => {
      let v = parseFloat(input.value);
      if (isNaN(v)) v = min;
      input.value = Math.min(max, Math.max(min, v));
    });
  }
  bindStepper("area-minus", "area-plus", "area", 20, 300, 1);
  bindStepper("bath-minus", "bath-plus", "bath-count", 1, 3, 1);
  bindStepper("lf-minus", "lf-plus", "l-floor", 1, 80, 0.5);
  bindStepper("lw-minus", "lw-plus", "l-wall", 1, 200, 0.5);

  // ---- 瓷砖：片数 + 整箱（损耗按规格+铺贴方式） ----
  function tileRows(area, specKey, title, note, price, group) {
    const t = TILE[specKey];
    const waste = t.ws + (lay === "diagonal" ? 0.07 : 0);
    const pieces = Math.ceil((area / t.area) * (1 + waste));
    const boxes = Math.ceil(pieces / t.box);
    return {
      name: title,
      num: pieces + " 片",
      unit: `约${boxes}整箱（${t.label}，每箱${t.box}片）`,
      note: note + `，${lay === "straight" ? "正铺" : "斜铺"}损耗${Math.round(waste * 100)}%`,
      brand: "建议广东砖，现场排版下料",
      price: price || "",
      group: group || "hard",
    };
  }

  // ---- 乳胶漆：13㎡/L/单遍，刷三遍 ----
  function paintCans(area) {
    const perCan = paintPack === "18" ? (18 * 13 / 3) : (5 * 13 / 3);
    return Math.ceil(area / perCan);
  }

  // ---- 整体 ----
  function rowsWhole(A, nBath) {
    const expK = A * 0.18; // 厨卫地面经验占比（未填实测时用）
    const kwFloor = parseFloat(document.getElementById("kw-floor").value);
    const kwWall = parseFloat(document.getElementById("kw-wall").value);
    const k = kwFloor > 0 ? kwFloor : expK;
    const wallArea = kwWall > 0 ? kwWall : k * 2.5;
    const rows = [];
    rows.push(tileRows(A * 0.82, document.getElementById("floor-tile").value, "客餐厅地面瓷砖", "客餐厅+卧室地面", "¥60-120/㎡"));
    rows.push(tileRows(k, "400x400", "厨卫地砖", "400×400墙地通铺找坡", "¥40-70/㎡"));
    rows.push(tileRows(wallArea, document.getElementById("wall-tile").value, "厨卫墙砖", "厨卫墙面", "¥50-90/㎡"));

    const wp = k * 1.8;
    const kg = wp * 2;
    rows.push({ name: "厨卫防水", num: Math.round(kg) + " kg", unit: `约${Math.ceil(kg / 18)}桶（18kg/桶，两遍）`, note: "地面+墙面30cm上翻", brand: "雨虹柔性防水，保3年", price: "¥80-120/桶", group: "hard" });

    const paintArea = A * 3.5;
    rows.push({ name: "乳胶漆（墙+顶）", num: paintCans(paintArea) + " 桶", unit: `${paintPack}L装，约${Math.round(paintArea)}㎡`, note: "立邦净味漆三遍", brand: "立邦净味漆，环保净味", price: paintPack === "18" ? "¥600-1200/桶" : "¥180-350/桶", group: "wall" });
    rows.push({ name: "找平腻子", num: Math.ceil(paintArea / 9) + " 袋", unit: "20kg/袋，刮2-3遍", note: "奥维环保腻子打底", brand: "配立邦净味漆", price: "¥35-60/袋", group: "wall" });

    rows.push({ name: "冷水管 20mm", num: Math.round(A * 1.1) + " 米", unit: "日丰管，水路走顶", note: "冷水支管", brand: "日丰管保10年", price: "¥15-22/米", group: "elec" });
    rows.push({ name: "热水管 25mm", num: Math.round(A * 0.7) + " 米", unit: "日丰管，水路走顶", note: "热水支管", brand: "日丰管保10年", price: "¥18-25/米", group: "elec" });

    rows.push({ name: "照明线 1.5²", num: Math.round(A * 0.7) + " 米", unit: "津成国标", note: "照明回路", brand: "津成电缆+日丰线管", price: "¥2.5-3.5/米", group: "elec" });
    rows.push({ name: "插座线 2.5²", num: Math.round(A * 1.6) + " 米", unit: "津成国标", note: "普通插座回路", brand: "津成电缆+日丰线管", price: "¥4.5-6.5/米", group: "elec" });
    rows.push({ name: "空调/厨卫 4²", num: Math.round(A * 0.5) + " 米", unit: "津成国标", note: "大功率专用回路", brand: "津成电缆+日丰线管", price: "¥8-11/米", group: "elec" });

    rows.push({ name: "美缝剂", num: Math.ceil((k + wallArea) / 10) + " 支", unit: "厨卫砖缝", note: "按贴砖面积估", brand: "防霉美缝", price: "¥15-30/支", group: "hard" });
    rows.push({ name: "开关插座", num: Math.ceil(A / 9) + " 个", unit: "公牛，含开关/插座/网络", note: "按建面估个数", brand: "公牛开关", price: "¥15-40/个", group: "elec" });
    return rows;
  }

  // ---- 局部 ----
  function rowsLocal() {
    const lf = clampNum(document.getElementById("l-floor").value, 1, 80, 6);
    const lw = clampNum(document.getElementById("l-wall").value, 1, 200, 18);
    const rows = [];
    if (localSpace === "kitchen") {
      rows.push(tileRows(lf, document.getElementById("floor-tile").value, "厨房地面瓷砖", "厨房地面", "¥40-70/㎡"));
      rows.push(tileRows(lw, document.getElementById("wall-tile").value, "厨房墙砖", "墙面展开面积", "¥50-90/㎡"));
      rows.push({ name: "美缝剂", num: Math.ceil((lf + lw) / 10) + " 支", unit: "砖缝", note: "按贴砖面积估", brand: "防霉美缝", price: "¥15-30/支", group: "hard" });
      rows.push({ name: "开关插座", num: "6 个", unit: "公牛", note: "厨房常用位数", brand: "公牛开关", price: "¥15-40/个", group: "elec" });
      rows.push({ name: "冷热水管", num: Math.round(lf * 3) + " 米", unit: "冷水20/热水25", note: "局部水路，水路走顶", brand: "日丰管", price: "¥15-25/米", group: "elec" });
      rows.push({ name: "电线", num: Math.round(lf * 4) + " 米", unit: "2.5²为主", note: "局部回路", brand: "津成国标电缆", price: "¥4.5-6.5/米", group: "elec" });
    } else if (localSpace === "bath") {
      rows.push(tileRows(lf, document.getElementById("floor-tile").value, "卫生间地面瓷砖", "卫生间地面", "¥40-70/㎡"));
      rows.push(tileRows(lw, document.getElementById("wall-tile").value, "卫生间墙砖", "墙面展开面积", "¥50-90/㎡"));
      const kg = lf * 1.8 * 2;
      rows.push({ name: "卫生间防水", num: Math.round(kg) + " kg", unit: `约${Math.ceil(kg / 18)}桶（18kg/桶，两遍）`, note: "地面+墙面1.8m上翻", brand: "雨虹柔性防水，保3年", price: "¥80-120/桶", group: "hard" });
      rows.push({ name: "美缝剂", num: Math.ceil((lf + lw) / 10) + " 支", unit: "砖缝", note: "按贴砖面积估", brand: "防霉美缝", price: "¥15-30/支", group: "hard" });
      rows.push({ name: "开关插座", num: "3 个", unit: "公牛，防溅盒", note: "卫生间常用位数", brand: "公牛开关", price: "¥15-40/个", group: "elec" });
      rows.push({ name: "冷热水管", num: Math.round(lf * 3) + " 米", unit: "冷水20/热水25", note: "局部水路，水路走顶", brand: "日丰管", price: "¥15-25/米", group: "elec" });
      rows.push({ name: "电线", num: Math.round(lf * 4) + " 米", unit: "2.5²为主", note: "局部回路", brand: "津成国标电缆", price: "¥4.5-6.5/米", group: "elec" });
    } else if (localSpace === "wall") {
      const area = lw * 0.85;
      rows.push({ name: "乳胶漆（墙面）", num: paintCans(area) + " 桶", unit: `${paintPack}L装，涂刷约${Math.round(area)}㎡`, note: "扣15%门窗，立邦净味三遍", brand: "立邦净味漆，墙面保1年", price: paintPack === "18" ? "¥600-1200/桶" : "¥180-350/桶", group: "wall" });
      rows.push({ name: "找平腻子", num: Math.ceil(area / 9) + " 袋", unit: "20kg/袋，刮2-3遍", note: "奥维环保腻子，含局部挂网", brand: "配立邦净味漆", price: "¥35-60/袋", group: "wall" });
    } else if (localSpace === "floor") {
      rows.push(tileRows(lf, document.getElementById("floor-tile").value, "地面铺砖", "地面面积", "¥40-120/㎡"));
      rows.push({ name: "美缝剂", num: Math.ceil(lf / 10) + " 支", unit: "砖缝", note: "按贴砖面积估", brand: "防霉美缝", price: "¥15-30/支", group: "hard" });
    }
    return rows;
  }

  function clampNum(v, min, max, dft) {
    const n = parseFloat(v);
    if (isNaN(n)) return dft;
    return Math.min(max, Math.max(min, n));
  }

  function calc() {
    let rows, summary;
    if (mode === "whole") {
      const A = clampNum(document.getElementById("area").value, 20, 300, 80);
      const nBath = Math.round(clampNum(document.getElementById("bath-count").value, 1, 3, 1));
      rows = rowsWhole(A, nBath);
      summary = `建筑面积 ${A}㎡ · ${nBath}个卫生间 · ${lay === "straight" ? "正铺" : "斜铺"} · ${paintPack}L乳胶漆 · 经验估算含损耗`;
    } else {
      rows = rowsLocal();
      const name = { kitchen: "厨房", bath: "卫生间", wall: "墙面", floor: "地面" }[localSpace];
      const paintTag = localSpace === "wall" ? ` · ${paintPack}L乳胶漆` : "";
      summary = `局部翻新 · ${name} · ${lay === "straight" ? "正铺" : "斜铺"}${paintTag}`;
    }
    renderResult(summary, rows);
    saveState();
  }

  function cardHtml(r) {
    return `
        <div class="mat-card">
          <div class="mat-info">
            <div class="mat-name">${r.name}</div>
            <div class="mat-note">${r.note}<br/>${r.brand}</div>
            ${r.price ? `<div class="mat-price">材料参考 ${r.price}（不含人工）</div>` : ""}
          </div>
          <div class="mat-qty">
            <div class="mat-num">${r.num}</div>
            <div class="mat-unit">${r.unit}</div>
          </div>
        </div>`;
  }

  function renderResult(summary, rows) {
    document.getElementById("summary-bar").textContent = summary;
    const groups = [
      { key: "hard", title: "硬装（贴砖 / 防水 / 美缝）" },
      { key: "wall", title: "墙面（漆 / 腻子）" },
      { key: "elec", title: "水电（管材 / 电线 / 开关）" },
    ];
    let html = "";
    groups.forEach((g) => {
      const items = rows.filter((r) => r.group === g.key);
      if (!items.length) return;
      html += `<div class="group-title">${g.title}</div>` + items.map(cardHtml).join("");
    });
    document.getElementById("mat-results").innerHTML = html;
    formView.classList.add("hidden");
    resultView.classList.remove("hidden");
    ctaBar.classList.add("hidden");
    window.scrollTo(0, 0);
  }

  // ---- 复制清单（直接从结果 DOM 读取） ----
  document.getElementById("copy-btn").addEventListener("click", async () => {
    const cards = [...document.querySelectorAll(".mat-card")];
    const lines = ["【材料采购清单】", ""];
    cards.forEach((c) => {
      const name = c.querySelector(".mat-name").innerText;
      const num = c.querySelector(".mat-num").innerText;
      const unit = c.querySelector(".mat-unit").innerText;
      const priceEl = c.querySelector(".mat-price");
      const price = priceEl ? `（${priceEl.innerText.replace("材料参考 ", "")}）` : "";
      lines.push(`${name}：${num} ${unit}${price}`);
    });
    lines.push("", "本清单为估算参考，请结合现场实际采购核算。");
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      const btn = document.getElementById("copy-btn");
      const old = btn.innerText;
      btn.innerText = "已复制到剪贴板 ✓";
      setTimeout(() => (btn.innerText = old), 1800);
    } catch (e) { alert(text); }
  });

  // ---- 生成清单图片 ----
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

  function generateImage() {
    const blocks = [];
    document.querySelectorAll("#mat-results > *").forEach((el) => {
      if (el.classList.contains("group-title")) {
        blocks.push({ type: "g", text: el.innerText });
      } else {
        blocks.push({
          type: "c",
          name: el.querySelector(".mat-name").innerText,
          num: el.querySelector(".mat-num").innerText,
          unit: el.querySelector(".mat-unit").innerText,
          price: el.querySelector(".mat-price") ? el.querySelector(".mat-price").innerText.replace("材料参考 ", "") : "",
        });
      }
    });

    const W = 750, pad = 28;
    // 先量高度
    let H = 250;
    blocks.forEach((b) => { H += b.type === "g" ? 52 : 78; });
    H += 190;

    const cv = document.createElement("canvas");
    cv.width = W * 2; cv.height = H * 2;
    const ctx = cv.getContext("2d");
    ctx.scale(2, 2);
    ctx.textBaseline = "middle";

    // 背景
    ctx.fillStyle = "#f7f3ee"; ctx.fillRect(0, 0, W, H);

    // 顶部标题条
    ctx.fillStyle = "#e8552f"; ctx.fillRect(0, 0, W, 150);
    ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
    ctx.font = "bold 38px PingFang SC, Microsoft YaHei, sans-serif";
    ctx.fillText("材料采购清单", W / 2, 62);
    ctx.font = "20px PingFang SC, Microsoft YaHei, sans-serif";
    ctx.fillText("估算用量 · 采购参考", W / 2, 108);

    // 概览
    let y = 196;
    const summary = document.getElementById("summary-bar").innerText;
    ctx.fillStyle = "#efe7dd"; rr(ctx, pad, y - 22, W - pad * 2, 48, 10); ctx.fill();
    ctx.fillStyle = "#5a5048"; ctx.font = "19px PingFang SC, Microsoft YaHei, sans-serif";
    ctx.fillText(summary, W / 2, y + 2);
    y += 64;

    blocks.forEach((b) => {
      if (b.type === "g") {
        ctx.textAlign = "left";
        ctx.fillStyle = "#b06a3a"; ctx.font = "bold 21px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText(b.text, pad, y + 14);
        y += 52;
      } else {
        ctx.fillStyle = "#ffffff"; rr(ctx, pad, y, W - pad * 2, 66, 12); ctx.fill();
        ctx.textAlign = "left";
        ctx.fillStyle = "#2b2b2b"; ctx.font = "bold 23px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText(b.name, pad + 18, y + 26);
        if (b.price) {
          ctx.fillStyle = "#d97a3a"; ctx.font = "17px PingFang SC, Microsoft YaHei, sans-serif";
          ctx.fillText(b.price, pad + 18, y + 50);
        }
        ctx.textAlign = "right";
        ctx.fillStyle = "#e8552f"; ctx.font = "bold 28px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText(b.num, W - pad - 18, y + 26);
        ctx.fillStyle = "#8a8078"; ctx.font = "16px PingFang SC, Microsoft YaHei, sans-serif";
        ctx.fillText(b.unit, W - pad - 18, y + 50);
        y += 78;
      }
    });

    // 底部
    y += 20;
    ctx.textAlign = "center";
    ctx.fillStyle = "#9a9088"; ctx.font = "17px PingFang SC, Microsoft YaHei, sans-serif";
    ctx.fillText("用量为估算参考，请结合现场实际采购核算", W / 2, y);

    const url = cv.toDataURL("image/png");
    document.getElementById("img-preview").src = url;
    document.getElementById("img-download").href = url;
    document.getElementById("img-modal").classList.remove("hidden");
  }

  document.getElementById("img-btn").addEventListener("click", generateImage);
  document.getElementById("img-close").addEventListener("click", () => document.getElementById("img-modal").classList.add("hidden"));
  document.getElementById("img-cancel").addEventListener("click", () => document.getElementById("img-modal").classList.add("hidden"));

  document.getElementById("cta-bar-btn").addEventListener("click", calc);
  document.getElementById("back-btn").addEventListener("click", () => {
    resultView.classList.add("hidden");
    formView.classList.remove("hidden");
    ctaBar.classList.remove("hidden");
    window.scrollTo(0, 0);
  });

  loadState();
})();
