/* CROWN Watch — 歴代スペックの散布図。軸の選択と、PDF・Excelへの出力(外部ライブラリなし) */
"use strict";
window.CrownGraph = (() => {
  const W = 1280, H = 820, GEN = "gen";
  // PDFとExcelでは画像に変換するため、Webフォントでなく端末のフォントを使う
  const FONT = "'Hiragino Sans','Yu Gothic UI','Meiryo','Noto Sans CJK JP','Noto Sans JP',sans-serif";
  const THEMES = {
    dark: { bg: "#181622", band: "#1f1c2b", grid: "#322e42", ink: "#f1eff5", muted: "#a5a0b5", sedan: "#338ced", hardtop: "#e76624", wagon: "#00a888", suv: "#d8d4e2" },
    light: { bg: "#ffffff", band: "#f5f4f7", grid: "#dcdae2", ink: "#1b1923", muted: "#5d5969", sedan: "#257de0", hardtop: "#e0601f", wagon: "#009e7f", suv: "#4a4656" },
  };
  const KINDS = [["sedan", "セダン"], ["hardtop", "ハードトップ（HT）"], ["wagon", "ワゴン・エステート"], ["suv", "クロスオーバー・スポーツ"]];
  const kindOf = (body) => (/セダン/.test(body) ? "sedan" : /ハードトップ/.test(body) ? "hardtop" : /ワゴン|エステート/.test(body) ? "wagon" : "suv");
  const shortBody = (b) => b.replace("ハードトップ", "HT").replace("（ピラード）", "").replace("ステーションワゴン", "ワゴン").replace("（ワゴン）", "");
  const genName = (g) => (g === 1 ? "初代" : g + "代目");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fmt = (n) => n.toLocaleString("ja-JP");

  /* ---- 値の取り出し ---- */
  const num = (s) => Number(s.replace(/,/g, ""));
  // 「4,690（2.0L）」のような但し書きを、そのエンジンに当てはまるかで選ぶ。該当する値が不明なら null
  function pick(value, engine) {
    if (!value) return null;
    const rows = [].concat(value).map((text) => ({ text, note: (text.match(/（(.*)）/) || [])[1] || "" }));
    const cc = num((engine.cc.match(/^[\d,]+/) || ["0"])[0]), liter = (cc / 1000).toFixed(1) + "L";
    const phev = /PHEV/.test(engine.code), turbo = /ターボ/.test(engine.form) && !/ディーゼル/.test(engine.form);
    const rules = [ // [この但し書きか, このエンジンに当てはまるか]
      [/\d\.\dL/, (n) => n.includes(liter)],
      [/5ナンバー/, () => liter === "2.0L" || liter === "2.4L"],
      [/PHEV|HEV/, (n) => phev === /PHEV/.test(n)],
      [/ターボ/, () => turbo],
    ];
    const fits = (r) => { const rule = rules.find(([re]) => re.test(r.note)); return rule ? rule[1](r.note) : undefined; };
    return (rows.find((r) => fits(r) === true) || rows.find((r) => /その他/.test(r.note) && fits(r) === undefined && rows.some((o) => fits(o) === false))
      || (fits(rows[0]) === undefined ? rows[0] : rows.find((r) => !r.note)) || {}).text || null;
  }
  // 「1,440〜1,470」は中央値。トレッドは「前／後」
  const size = (text, part = 0) => {
    const nums = (text.replace(/（.*/, "").split("／")[part] || "").split("〜").filter(Boolean).map(num);
    return nums.length ? nums.reduce((a, b) => a + b) / nums.length : null;
  };
  const dim = (key, part) => (car, engine) => { const t = pick(car[key], engine); return t && [size(t, part), t]; };
  // 燃料電池車はエンジンがないため、エンジンの項目では対象外にする
  const eng = (key, re) => (car, e) => { const m = /^\d/.test(e.cc) && e[key] && e[key].match(re); return m && [num(m[1]), e[key]]; };
  const AXES = {
    [GEN]: { label: "世代・ボデー形状", unit: "" },
    length: { label: "全長", unit: "mm", get: dim("length") },
    width: { label: "全幅", unit: "mm", get: dim("width") },
    height: { label: "全高", unit: "mm", get: dim("height") },
    wheelbase: { label: "ホイールベース", unit: "mm", get: dim("wheelbase") },
    treadF: { label: "トレッド前", unit: "mm", get: dim("tread", 0) },
    treadR: { label: "トレッド後", unit: "mm", get: dim("tread", 1) },
    cc: { label: "エンジン排気量", unit: "cc", get: eng("cc", /^([\d,]+)cc/) },
    power: { label: "エンジン最大出力", unit: "PS", get: eng("power", /^([\d,]+)PS/) },
    torque: { label: "エンジン最大トルク", unit: "N·m", get: eng("torque", /^([\d,]+)N·m/) },
  };
  const axisTitle = (k) => AXES[k].label + (AXES[k].unit ? "（" + AXES[k].unit + "）" : "");

  // 古い順に並べた車両ごとに、エンジン別の点を作り、同じ値はまとめる
  function dataset(cars, xKey, yKey) {
    const rows = [], missing = [];
    cars.forEach((car, i) => {
      const own = new Map();
      for (const e of car.engines) {
        const at = (k) => (k === GEN ? [i + 1, genName(car.gen) + " " + car.body] : AXES[k].get(car, e));
        const x = at(xKey), y = at(yKey);
        if (!x || !y || x[0] == null || y[0] == null) continue;
        const id = x[0] + "|" + y[0];
        if (own.has(id)) own.get(id).engines.push(e.code);
        else own.set(id, { car, x: x[0], y: y[0], xText: x[1], yText: y[1], engines: [e.code] });
      }
      rows.push(...own.values());
      if (!own.size) missing.push(genName(car.gen) + " " + car.body);
    });
    const groups = new Map();
    for (const r of rows) {
      const id = r.x + "|" + r.y;
      if (!groups.has(id)) groups.set(id, { x: r.x, y: r.y, rows: [] });
      groups.get(id).rows.push(r);
    }
    for (const g of groups.values()) {
      const by = new Map();
      for (const r of g.rows) by.set(r.car.gen, (by.get(r.car.gen) || new Set()).add(shortBody(r.car.body)));
      g.lines = [...by].map(([gen, bodies]) => (gen === 1 ? "初代" : gen + "代") + " " + [...bodies].join("・"));
      g.kinds = KINDS.map(([k]) => k).filter((k) => g.rows.some((r) => kindOf(r.car.body) === k));
    }
    return { rows, groups: [...groups.values()], missing };
  }

  /* ---- 描画 ---- */
  const ctx = document.createElement("canvas").getContext("2d");
  const textWidth = (s, px) => { ctx.font = "500 " + px + "px " + FONT; return ctx.measureText(s).width; };
  function ticks(values) {
    let lo = Math.min(...values), hi = Math.max(...values);
    const pad = (hi - lo || hi * 0.1) * 0.07;
    lo -= pad; hi += pad;
    const raw = (hi - lo) / 7, mag = 10 ** Math.floor(Math.log10(raw));
    const step = Math.max(1, [1, 2, 5, 10].find((m) => m * mag >= raw) * mag);
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
    return Object.assign(out, { lo, hi, step });
  }
  /* 点の名前の配置。重なりや引き出し線の交差に点数を付け、合計が小さくなる位置へ順に動かす */
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const gap = (p, b) => Math.hypot(Math.max(b.x - p.px, 0, p.px - b.x - b.w), Math.max(b.y - p.py, 0, p.py - b.y - b.h));
  const side = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const cross = (l, m) => side(...l, m[0], m[1]) * side(...l, m[2], m[3]) < 0 && side(...m, l[0], l[1]) * side(...m, l[2], l[3]) < 0;
  const cuts = (l, b) => {
    const inside = (x, y) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
    return inside(l[0], l[1]) || inside(l[2], l[3]) || cross(l, [b.x, b.y, b.x + b.w, b.y + b.h]) || cross(l, [b.x, b.y + b.h, b.x + b.w, b.y]);
  };
  const distToLine = (p, l) => {
    const dx = l[2] - l[0], dy = l[3] - l[1], t = Math.max(0, Math.min(1, ((p.px - l[0]) * dx + (p.py - l[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.px - l[0] - t * dx, p.py - l[1] - t * dy);
  };
  const HARD = 1000;
  function placeLabels(points, box) {
    const LH = 13;
    for (const p of points) {
      p.w = Math.max(...p.lines.map((l) => textWidth(l, 11))) + 4;
      p.h = p.lines.length * LH;
      p.label = null;
      p.crowd = points.filter((q) => Math.hypot(p.px - q.px, p.py - q.py) < 60).length;
      p.options = [];
      for (let r = 9; r < 330; r += r < 40 ? 5 : 11) {
        for (let k = 0; k < 24; k++) {
          const a = (k * Math.PI) / 12, c = Math.cos(a), s = Math.sin(a);
          const b = { x: p.px + c * r + (c > 0.2 ? 0 : c < -0.2 ? -p.w : -p.w / 2), y: p.py + s * r + (Math.abs(s) < 0.2 ? -p.h / 2 : s > 0 ? 0 : -p.h), w: p.w, h: p.h };
          if (b.x < box.x || b.y < box.y || b.x + b.w > box.x + box.w || b.y + b.h > box.y + box.h) continue;
          const marks = points.filter((q) => gap(q, b) < 6).length;
          b.line = [p.px, p.py, Math.max(b.x, Math.min(p.px, b.x + b.w)), Math.max(b.y, Math.min(p.py, b.y + b.h))];
          if (marks && p.options.length) continue;
          // 他の点の方が近い名前は、どの点のものか分かるように引き出し線を付ける
          const near = Math.min(...points.filter((q) => q !== p).map((q) => gap(q, b)), Infinity);
          b.leader = r > 14 || near < gap(p, b) + 3;
          b.cost = r + (Math.abs(s) > 0.8 ? 5 : 0) + (b.leader ? 8 : 0) + marks * HARD
            + (b.leader ? points.filter((q) => q !== p && distToLine(q, b.line) < 6).length * 150 : 0);
          p.options.push(b);
        }
      }
      p.options.sort((a, b) => a.cost - b.cost);
    }
    const clash = (a, b) => (hit(a, b) ? HARD : 0) + (a.leader && cuts(a.line, b) ? 130 : 0) + (b.leader && cuts(b.line, a) ? 130 : 0)
      + (a.leader && b.leader && cross(a.line, b.line) ? 150 : 0);
    const order = [...points].sort((a, b) => b.crowd - a.crowd);
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (const p of order) {
        const others = points.filter((q) => q !== p && q.label).map((q) => q.label);
        const total = (o, limit) => { let sum = o.cost; for (const q of others) { sum += clash(o, q); if (sum >= limit) break; } return sum; };
        let best = p.label, low = best ? total(best, Infinity) : Infinity;
        for (const o of p.options) {
          if (o.cost >= low) break;
          const sum = total(o, low);
          if (sum < low) { best = o; low = sum; }
        }
        if (best !== p.label) { p.label = best; moved = true; }
        p.bad = low >= HARD;
      }
      if (!moved) break;
    }
    return points.filter((p) => p.bad).length;
  }

  function draw(cars, xKey, yKey, themeName) {
    const c = THEMES[themeName], { rows, groups, missing } = dataset(cars, xKey, yKey), out = [];
    const text = (x, y, s, o = {}) => out.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size || 12}" font-weight="${o.weight || 400}" fill="${o.fill || c.muted}" text-anchor="${o.anchor || "start"}"${o.halo ? ` stroke="${c.bg}" stroke-width="3" stroke-linejoin="round" paint-order="stroke"` : ""}${o.rotate ? ` transform="rotate(${o.rotate} ${x.toFixed(1)} ${y.toFixed(1)})"` : ""}>${esc(s)}</text>`);
    const line = (x1, y1, x2, y2, stroke = c.grid, w = 1) => out.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="${w}"/>`);
    const box = { x: yKey === GEN ? 232 : 88, y: 70 };
    box.w = W - 24 - box.x;
    box.h = H - (xKey === GEN ? 226 : 78) - box.y;
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}"><rect width="${W}" height="${H}" fill="${c.bg}"/>`);
    text(24, 34, `歴代クラウン　${AXES[yKey].label} × ${AXES[xKey].label}`, { size: 18, weight: 700, fill: c.ink });
    let lx = W - 24;
    for (const [k, name] of [...KINDS].reverse()) {
      lx -= textWidth(name, 12);
      text(lx, 33, name, { fill: c.ink });
      out.push(`<circle cx="${lx - 10}" cy="29" r="5" fill="${c[k]}"/>`);
      lx -= 34;
    }

    const scale = (key, start, length, flip) => {
      const t = key === GEN ? null : ticks(rows.map((r) => (flip ? r.y : r.x)));
      const lo = t ? t.lo : 0.5, hi = t ? t.hi : cars.length + 0.5;
      return { t, at: (v) => (flip ? start + length - ((v - lo) / (hi - lo)) * length : start + ((v - lo) / (hi - lo)) * length) };
    };
    const sx = scale(xKey, box.x, box.w, false), sy = scale(yKey, box.y, box.h, true);
    // 世代の軸は、世代ごとの帯とボデー形状の名前で示す
    const spans = [];
    cars.forEach((car, i) => { const s = spans[spans.length - 1]; if (s && s.gen === car.gen) s.to = i + 1; else spans.push({ gen: car.gen, from: i + 1, to: i + 1 }); });
    if (xKey === GEN) {
      spans.forEach((s, i) => {
        const a = sx.at(s.from - 0.5), b = sx.at(s.to + 0.5);
        if (i % 2 === 0) out.push(`<rect x="${a.toFixed(1)}" y="${box.y}" width="${(b - a).toFixed(1)}" height="${box.h + 158}" fill="${c.band}"/>`);
        text((a + b) / 2, box.y + box.h + 150, s.gen === 1 ? "初代" : s.gen + "代", { size: 10.5, weight: 700, fill: c.ink, anchor: "middle" });
      });
      cars.forEach((car, i) => text(sx.at(i + 1) + 4, box.y + box.h + 8, car.body.replace("（ピラード）", ""), { size: 11, fill: c.ink, anchor: "end", rotate: -90 }));
    }
    if (yKey === GEN) {
      spans.forEach((s, i) => {
        const a = sy.at(s.to + 0.5), b = sy.at(s.from - 0.5);
        if (i % 2 === 0) out.push(`<rect x="44" y="${a.toFixed(1)}" width="${box.x + box.w - 44}" height="${(b - a).toFixed(1)}" fill="${c.band}"/>`);
        text(52, (a + b) / 2 + 4, s.gen === 1 ? "初代" : s.gen + "代", { size: 12, weight: 700, fill: c.ink });
      });
      cars.forEach((car, i) => text(box.x - 8, sy.at(i + 1) + 4, car.body.replace("（ピラード）", ""), { size: 11, fill: c.ink, anchor: "end" }));
    }
    for (const v of sx.t || []) { line(sx.at(v), box.y, sx.at(v), box.y + box.h); text(sx.at(v), box.y + box.h + 20, fmt(v), { anchor: "middle" }); }
    for (const v of sy.t || []) { line(box.x, sy.at(v), box.x + box.w, sy.at(v)); text(box.x - 8, sy.at(v) + 4, fmt(v), { anchor: "end" }); }
    line(box.x, box.y + box.h, box.x + box.w, box.y + box.h, c.muted);
    line(box.x, box.y, box.x, box.y + box.h, c.muted);
    text(box.x + box.w / 2, H - (xKey === GEN ? 40 : 34), axisTitle(xKey), { size: 13, weight: 700, fill: c.ink, anchor: "middle" });
    text(26, box.y + box.h / 2, axisTitle(yKey), { size: 13, weight: 700, fill: c.ink, anchor: "middle", rotate: -90 });
    text(W - 24, H - 12, "CROWN Watch（非公式）　主に発売時の代表グレードの値。1980年代半ばまでの出力・トルクはグロス値とみられます", { size: 10, anchor: "end" });

    for (const g of groups) { g.px = sx.at(g.x); g.py = sy.at(g.y); }
    // 世代が軸のときは軸の目盛りで車両が分かるため、点の横の名前は省く
    const labelled = xKey !== GEN && yKey !== GEN;
    const overlaps = labelled ? placeLabels(groups, { x: box.x + 4, y: box.y + 2, w: box.w - 6, h: box.h - 4 }) : 0;
    if (labelled) for (const g of groups) if (g.label.leader) line(...g.label.line, c.muted, 0.9);
    groups.forEach((g, i) => {
      const n = g.kinds.length, r = 5;
      out.push(`<g data-i="${i}"><circle cx="${g.px.toFixed(1)}" cy="${g.py.toFixed(1)}" r="${r + 1.5}" fill="${c.bg}"/>`);
      if (n === 1) out.push(`<circle cx="${g.px.toFixed(1)}" cy="${g.py.toFixed(1)}" r="${r}" fill="${c[g.kinds[0]]}"/>`);
      else g.kinds.forEach((k, j) => { // 複数のボデー形状が重なる点は色を分割する
        const p = (t) => { const a = (t / n) * 2 * Math.PI - Math.PI / 2; return (g.px + r * Math.cos(a)).toFixed(2) + " " + (g.py + r * Math.sin(a)).toFixed(2); };
        out.push(`<path d="M${g.px.toFixed(2)} ${g.py.toFixed(2)}L${p(j)}A${r} ${r} 0 0 1 ${p(j + 1)}Z" fill="${c[k]}"/>`);
      });
      out.push("</g>");
    });
    if (labelled) for (const g of groups) g.lines.forEach((l, j) => text(g.label.x + 2, g.label.y + 10 + j * 13, l, { size: 11, weight: 500, fill: c.ink, halo: true }));
    out.push("</svg>");
    return { svg: out.join(""), rows, groups, missing, overlaps };
  }

  /* ---- ファイル出力 ---- */
  async function raster(svg, type, scale) {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })), img = new Image();
    try {
      img.src = url;
      await img.decode();
      const cv = document.createElement("canvas");
      cv.width = W * scale; cv.height = H * scale;
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      const blob = await new Promise((ok, ng) => cv.toBlob((b) => (b ? ok(b) : ng(new Error("画像化に失敗"))), type, 0.95));
      return { bytes: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height };
    } finally { URL.revokeObjectURL(url); }
  }
  const utf8 = (s) => new TextEncoder().encode(s);
  function concat(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  // A4横1ページにグラフの画像だけを置いたPDF
  function pdf(jpg) {
    const PW = 842, PH = 595, k = Math.min((PW - 40) / jpg.w, (PH - 40) / jpg.h), w = jpg.w * k, h = jpg.h * k;
    const content = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((PW - w) / 2).toFixed(2)} ${((PH - h) / 2).toFixed(2)} cm /G Do Q`;
    const objects = [
      [utf8("<</Type/Catalog/Pages 2 0 R>>")],
      [utf8("<</Type/Pages/Kids[3 0 R]/Count 1>>")],
      [utf8(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PW} ${PH}]/Resources<</XObject<</G 5 0 R>>>>/Contents 4 0 R>>`)],
      [utf8(`<</Length ${content.length}>>\nstream\n${content}\nendstream`)],
      [utf8(`<</Type/XObject/Subtype/Image/Width ${jpg.w}/Height ${jpg.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.bytes.length}>>\nstream\n`), jpg.bytes, utf8("\nendstream")],
    ];
    const parts = [utf8("%PDF-1.4\n")], offsets = [];
    let at = parts[0].length;
    const push = (b) => { parts.push(b); at += b.length; };
    objects.forEach((o, i) => { offsets.push(at); push(utf8(`${i + 1} 0 obj\n`)); o.forEach(push); push(utf8("\nendobj\n")); });
    const xref = at;
    push(utf8(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`));
    return concat(parts);
  }

  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  function zip(files) { // 無圧縮のZIP
    const local = [], central = [];
    let at = 0;
    const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5), day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const [name, data] of files) {
      const bytes = typeof data === "string" ? utf8(data) : data, path = utf8(name);
      let crc = 0xffffffff;
      for (const b of bytes) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8);
      const head = (sig, size) => { const v = new DataView(new ArrayBuffer(size)); v.setUint32(0, sig, true); return v; };
      const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, day, true); v.setUint32(o + 10, ~crc >>> 0, true); v.setUint32(o + 14, bytes.length, true); v.setUint32(o + 18, bytes.length, true); v.setUint16(o + 22, path.length, true); };
      const l = head(0x04034b50, 30), d = head(0x02014b50, 46);
      common(l, 4); common(d, 6);
      d.setUint16(4, 20, true); d.setUint32(42, at, true);
      local.push(new Uint8Array(l.buffer), path, bytes);
      central.push(new Uint8Array(d.buffer), path);
      at += 30 + path.length + bytes.length;
    }
    const dir = concat(central), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, dir.length, true); end.setUint32(16, at, true);
    return concat([...local, dir, new Uint8Array(end.buffer)]);
  }

  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS = "http://schemas.openxmlformats.org/", R = NS + "officeDocument/2006/relationships";
  const rels = (list) => XML + `<Relationships xmlns="${NS}package/2006/relationships">${list.map(([t, target], i) => `<Relationship Id="rId${i + 1}" Type="${R}/${t}" Target="${target}"/>`).join("")}</Relationships>`;
  const cellRef = (c, r) => String.fromCharCode(65 + c) + r;
  const cell = (v, c, r, s = 0) => (v == null || v === "" ? "" : typeof v === "number" ? `<c r="${cellRef(c, r)}" s="${s}"><v>${v}</v></c>` : `<c r="${cellRef(c, r)}" s="${s}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`);
  const sheet = (rows, cols, extra = "") => XML + `<worksheet xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${R}">${extra}<cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => (Array.isArray(v) ? cell(v[0], c, i + 1, v[1]) : cell(v, c, i + 1))).join("")}</row>`).join("")}</sheetData><drawing r:id="rId1"/></worksheet>`;
  const drawing = (body) => XML + `<xdr:wsDr xmlns:xdr="${NS}drawingml/2006/spreadsheetDrawing" xmlns:a="${NS}drawingml/2006/main" xmlns:r="${R}">${body}</xdr:wsDr>`;
  const anchor = (col, row, w, h, body) => `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${w * 9525}" cy="${h * 9525}"/>${body}<xdr:clientData/></xdr:oneCellAnchor>`;

  // 表のセルを参照する、Excel上で編集できる散布図
  function chartXml(view, xKey, yKey) {
    const n = view.rows.length, ref = (col, vals) => `<c:numRef><c:f>データ!$${col}$2:$${col}$${n + 1}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${n}"/>${vals.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("")}</c:numCache></c:numRef>`;
    const rich = (s, size, bold) => `<c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold}"/></a:pPr><a:r><a:rPr lang="ja-JP" sz="${size}" b="${bold}"/><a:t>${esc(s)}</a:t></a:r></a:p></c:rich>`;
    const title = (s, size) => `<c:title><c:tx>${rich(s, size, 1)}</c:tx><c:overlay val="0"/></c:title>`;
    const show = (v) => `<c:showLegendKey val="0"/><c:showVal val="${v}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;
    const seen = new Set(), solid = (h) => `<a:solidFill><a:srgbClr val="${h.slice(1).toUpperCase()}"/></a:solidFill>`;
    const labels = view.rows.map((r, i) => {
      const g = view.groups.find((q) => q.rows.includes(r)); // 重なる点は最初の1点だけに名前を付ける
      const first = !seen.has(g);
      seen.add(g);
      return first ? `<c:dLbl><c:idx val="${i}"/><c:tx>${rich(g.lines.join(" / "), 700, 0)}</c:tx><c:dLblPos val="r"/>${show(1)}</c:dLbl>` : `<c:dLbl><c:idx val="${i}"/><c:delete val="1"/></c:dLbl>`;
    }).join("");
    const marker = (k) => `<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${solid(THEMES.light[k])}</c:spPr></c:marker>`;
    const axis = (id, cross, pos, key, vals) => {
      const t = key === GEN ? null : ticks(vals), min = t ? Math.floor(t.lo / t.step) * t.step : 0, max = t ? Math.ceil(t.hi / t.step) * t.step : view.cars.length + 1, line = `<c:spPr><a:ln w="6350">${solid(THEMES.light.grid)}</a:ln></c:spPr>`;
      return `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/><c:max val="${max}"/><c:min val="${min}"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${key === GEN ? "" : `<c:majorGridlines>${line}</c:majorGridlines>`}${title(axisTitle(key) + (key === GEN ? "：番号はデータ表の並び順" : ""), 1000)}<c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>${line}<c:crossAx val="${cross}"/><c:crosses val="min"/><c:crossBetween val="midCat"/></c:valAx>`;
    };
    return XML + `<c:chartSpace xmlns:c="${NS}drawingml/2006/chart" xmlns:a="${NS}drawingml/2006/main" xmlns:r="${R}"><c:roundedCorners val="0"/><c:chart>${title(`歴代クラウン　${AXES[yKey].label} × ${AXES[xKey].label}`, 1400)}<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>歴代クラウン</c:v></c:tx><c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr>${marker("sedan")}${view.rows.map((r, i) => `<c:dPt><c:idx val="${i}"/>${marker(kindOf(r.car.body))}<c:bubble3D val="0"/></c:dPt>`).join("")}<c:dLbls>${labels}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${show(0)}</c:dLbls><c:xVal>${ref("F", view.rows.map((r) => r.x))}</c:xVal><c:yVal>${ref("G", view.rows.map((r) => r.y))}</c:yVal><c:smooth val="0"/></c:ser><c:axId val="111"/><c:axId val="222"/></c:scatterChart>${axis(111, 222, "b", xKey, view.rows.map((r) => r.x))}${axis(222, 111, "l", yKey, view.rows.map((r) => r.y))}</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
  }
  function xlsx(view, png, xKey, yKey, generations) {
    const head = (k, name) => name + "：" + axisTitle(k) + (k === GEN ? "の並び順" : "");
    const front = [[["歴代クラウン スペック散布図", 1]], ["横軸", axisTitle(xKey)], ["縦軸", axisTitle(yKey)], ["出力日", new Intl.DateTimeFormat("ja-JP", { dateStyle: "long" }).format(new Date())],
      ["備考", "主に発売時の代表グレードの値です。1980年代半ばまでの出力・トルクはグロス値とみられ、現在のネット値とは直接比べられません。"],
      ["", "範囲で示された寸法は中央値で描いています。編集できるグラフと元の数値は「データ」シートにあります。"],
      ["", view.missing.length ? "値が確認できず表示していない車両：" + view.missing.join("、") : ""], []];
    const table = [["No.", "世代", "ボデー形状", "販売期間", "エンジン型式", head(xKey, "横軸"), head(yKey, "縦軸"), "横軸の元の表記", "縦軸の元の表記"].map((h) => [h, 2]),
      ...view.rows.map((r, i) => [i + 1, genName(r.car.gen), r.car.body, r.car.years || generations[r.car.gen].years, r.engines.join("、"), [r.x, 3], [r.y, 3], r.xText, r.yText])];
    const type = (p, t) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`;
    const font = (x, color = "") => `<font>${x}<sz val="11"/>${color}<name val="Yu Gothic"/></font>`;
    return zip([
      ["[Content_Types].xml", XML + `<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${type("/xl/workbook.xml", "spreadsheetml.sheet.main")}${type("/xl/styles.xml", "spreadsheetml.styles")}${[1, 2].map((i) => type(`/xl/worksheets/sheet${i}.xml`, "spreadsheetml.worksheet") + type(`/xl/drawings/drawing${i}.xml`, "drawing")).join("")}${type("/xl/charts/chart1.xml", "drawingml.chart")}</Types>`],
      ["_rels/.rels", rels([["officeDocument", "xl/workbook.xml"]])],
      ["xl/workbook.xml", XML + `<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${R}"><sheets><sheet name="グラフ" sheetId="1" r:id="rId1"/><sheet name="データ" sheetId="2" r:id="rId2"/></sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", rels([["worksheet", "worksheets/sheet1.xml"], ["worksheet", "worksheets/sheet2.xml"], ["styles", "styles.xml"]])],
      ["xl/styles.xml", XML + `<styleSheet xmlns="${NS}spreadsheetml/2006/main"><fonts count="3">${font("")}${font("<b/>")}${font("<b/>", '<color rgb="FFFFFFFF"/>')}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3A3547"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`],
      ["xl/worksheets/sheet1.xml", sheet(front, [10, 24], '<sheetViews><sheetView showGridLines="0" tabSelected="1" workbookViewId="0"/></sheetViews>')],
      ["xl/worksheets/sheet2.xml", sheet(table, [6, 9, 26, 26, 30, 28, 28, 34, 34], '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>')],
      ["xl/worksheets/_rels/sheet1.xml.rels", rels([["drawing", "../drawings/drawing1.xml"]])],
      ["xl/worksheets/_rels/sheet2.xml.rels", rels([["drawing", "../drawings/drawing2.xml"]])],
      ["xl/drawings/drawing1.xml", drawing(anchor(0, 8, W, H, `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="グラフ" descr="歴代クラウンの散布図"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${W * 9525}" cy="${H * 9525}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`))],
      ["xl/drawings/drawing2.xml", drawing(anchor(10, 1, 1200, 720, `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="編集用グラフ"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS}drawingml/2006/chart"><c:chart xmlns:c="${NS}drawingml/2006/chart" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame>`))],
      ["xl/drawings/_rels/drawing1.xml.rels", rels([["image", "../media/image1.png"]])],
      ["xl/drawings/_rels/drawing2.xml.rels", rels([["chart", "../charts/chart1.xml"]])],
      ["xl/charts/chart1.xml", chartXml(view, xKey, yKey)],
      ["xl/media/image1.png", png.bytes],
    ]);
  }
  function save(bytes, type, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  /* ---- 画面 ---- */
  function init(specs) {
    const cars = [...specs.cars].reverse(), $ = (id) => document.getElementById(id);
    // 元の表は新しい順。古い順に直しても、同じ世代の中では元の並びを保つ
    cars.sort((a, b) => a.gen - b.gen || specs.cars.indexOf(a) - specs.cars.indexOf(b));
    const selX = $("graph-x"), selY = $("graph-y"), plot = $("graph"), tip = $("graph-tip");
    const stored = (() => { try { return JSON.parse(localStorage.getItem("crown-graph")) || {}; } catch { return {}; } })();
    for (const [sel, value] of [[selX, AXES[stored.x] ? stored.x : GEN], [selY, AXES[stored.y] ? stored.y : "length"]]) {
      for (const k of Object.keys(AXES)) sel.append(new Option(axisTitle(k), k));
      sel.value = value;
    }
    let view;
    const make = (theme) => Object.assign(draw(cars, selX.value, selY.value, theme), { cars });
    function render() {
      // 縦軸と横軸に同じ項目は選べない
      for (const [a, b] of [[selX, selY], [selY, selX]]) for (const o of a.options) o.disabled = o.value === b.value;
      try { localStorage.setItem("crown-graph", JSON.stringify({ x: selX.value, y: selY.value })); } catch { /* 保存できなくても表示はできる */ }
      view = make("dark");
      plot.innerHTML = view.svg;
      const svg = plot.firstElementChild;
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `歴代クラウンの散布図。横軸 ${axisTitle(selX.value)}、縦軸 ${axisTitle(selY.value)}`);
      tip.hidden = true;
      $("graph-count").textContent = view.rows.length + "点";
      $("graph-missing").textContent = view.missing.length ? "値が確認できず表示していない車両：" + view.missing.join("、") : "";
      const table = document.createElement("table");
      const add = (cells, tag) => { const tr = table.insertRow(); for (const s of cells) { const td = document.createElement(tag); td.textContent = s; tr.append(td); } };
      add(["世代", "ボデー形状", "エンジン型式", axisTitle(selX.value), axisTitle(selY.value)], "th");
      for (const r of view.rows) add([genName(r.car.gen), r.car.body, r.engines.join("、"), r.xText, r.yText], "td");
      $("graph-table").replaceChildren(table);
    }
    function point(event) {
      const svg = plot.firstElementChild, box = svg.getBoundingClientRect(), k = box.width / W;
      const x = (event.clientX - box.left) / k, y = (event.clientY - box.top) / k;
      const near = view.groups.map((g) => [Math.hypot(g.px - x, g.py - y), g]).sort((a, b) => a[0] - b[0])[0];
      tip.hidden = !near || near[0] > 18 / Math.min(1, k);
      if (tip.hidden) return;
      const g = near[1], head = document.createElement("strong"), val = (key, v) => (key === GEN ? "" : AXES[key].label + " " + fmt(v) + AXES[key].unit);
      head.textContent = [val(selX.value, g.x), val(selY.value, g.y)].filter(Boolean).join(" / ");
      tip.replaceChildren(head, ...g.rows.map((r) => Object.assign(document.createElement("span"), { textContent: `${genName(r.car.gen)} ${r.car.body}（${r.engines.join("、")}）` })));
      const wrap = tip.parentElement.getBoundingClientRect();
      const px = box.left - wrap.left + g.px * k, py = box.top - wrap.top + g.py * k;
      tip.style.left = Math.max(8, Math.min(px + 14, wrap.width - tip.offsetWidth - 8)) + "px";
      tip.style.top = (py + 14 + tip.offsetHeight > wrap.height ? Math.max(4, py - tip.offsetHeight - 14) : py + 14) + "px";
    }
    plot.addEventListener("pointermove", point);
    plot.addEventListener("pointerdown", point);
    plot.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") tip.hidden = true; });
    plot.addEventListener("scroll", () => { tip.hidden = true; });
    selX.addEventListener("change", render);
    selY.addEventListener("change", render);
    const file = (ext) => `歴代クラウン_${AXES[selX.value].label}×${AXES[selY.value].label}.${ext}`;
    const output = (button, fn) => button.addEventListener("click", async () => {
      button.disabled = true;
      $("graph-status").textContent = "";
      try { await fn(); } catch (e) { console.error(e); $("graph-status").textContent = "ファイルを作成できませんでした。もう一度お試しください。"; }
      button.disabled = false;
    });
    output($("graph-pdf"), async () => save(pdf(await raster(make("light").svg, "image/jpeg", 3)), "application/pdf", file("pdf")));
    output($("graph-xlsx"), async () => {
      const v = make("light"), x = selX.value, y = selY.value;
      save(xlsx(v, await raster(v.svg, "image/png", 2), x, y, specs.generations), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", file("xlsx"));
    });
    render();
    return { cars, draw, AXES };
  }
  return { init, pick };
})();
