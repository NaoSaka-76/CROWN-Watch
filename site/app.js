(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const REGIONS = [["global", "Global"], ["jp", "日本"], ["overseas", "海外"]];
  const SORTS = [["ts", "最新順"], ["views", "アクセス数順"]];
  const KIND = { official: "トヨタ公式", dealer: "販売店公式", media: "メディア" };
  const EVENT_KINDS = [["all", "すべて"], ["event", "販売店・公式"], ["meet", "オフ会"]];
  const ORIGIN = { official: ["official", "トヨタ公式"], dealer: ["dealer", "販売店公式"], media: ["media", "メディア"], video: ["video", "YouTube"], sns: ["sns", "SNS"] };
  const MARKET = { jp: "日本", us: "米国", tw: "台湾", other: "その他海外" };
  const PAGE = { topics: 10, events: 10, videos: 24, reviews: 24 };
  const MOODS = [["all", "すべて"], ["pos", "ポジティブ"], ["neg", "ネガティブ"]];
  const MOOD_LABEL = { pos: "ポジティブ", neg: "ネガティブ", mid: "中間" };
  const VARIANTS = [["all", "全タイプ"], ["crossover", "クロスオーバー"], ["sport", "スポーツ"], ["estate", "エステート"], ["sedan", "セダン"]];
  const VARIANT_LABEL = Object.fromEntries(VARIANTS.slice(1));
  const GENS = ["all", ...Array.from({ length: 16 }, (_, i) => 16 - i), "unknown"];
  const REFRESH_MS = 10 * 60 * 1000;

  let data = null;
  const state = load("crownwatch_state", { topicsRegion: "global", eventsKind: "all", videosRegion: "global", videosSort: "ts", mood: "all", gen: "all", variant: "all" });
  const shown = { ...PAGE };

  function load(key, fallback) {
    try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || "{}") }; } catch { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* プライベートモード等 */ }
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function link(url) {
    const a = el("a");
    if (/^https:\/\//.test(url)) a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  const dateFmt = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" });
  const timeFmt = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const isNew = (ts) => Date.now() / 1000 - ts < 86400;
  function ago(ts) {
    const s = Math.max(0, Date.now() / 1000 - ts);
    for (const [sec, unit] of [[31557600, "年"], [2629800, "か月"], [604800, "週間"], [86400, "日"], [3600, "時間"]]) {
      // YouTube側の粒度で丸めた値なので、境界で1単位小さく出ないよう少し余裕を持たせる
      if (s >= sec * 0.98) return Math.floor(s / sec + 0.02) + unit + "前";
    }
    return "1時間以内";
  }
  const views = (n) => (n >= 1e4 ? (n / 1e4).toFixed(n < 1e5 ? 1 : 0) + "万" : n.toLocaleString("ja-JP")) + "回視聴";

  function topicItem(t) {
    const li = el("li"), a = link(t.url), meta = el("span", "meta");
    meta.append(el("time", "", dateFmt.format(t.ts * 1000)), el("span", "kind kind--" + t.kind, KIND[t.kind]),
      el("span", "", MARKET[t.market]), el("span", "", t.source));
    if (isNew(t.ts)) meta.append(el("span", "new", "NEW"));
    a.append(meta, el("span", "title", t.title));
    if (t.ja) a.append(el("span", "ja", t.ja));
    li.append(a);
    return li;
  }
  function videoItem(v) {
    const li = el("li"), a = link("https://www.youtube.com/watch?v=" + encodeURIComponent(v.id)), img = el("img", "thumb");
    img.src = "https://i.ytimg.com/vi/" + encodeURIComponent(v.id) + "/mqdefault.jpg";
    img.alt = "";
    img.loading = "lazy";
    const meta = el("span", "meta"), title = el("span", "title", v.title);
    title.title = v.title;
    meta.append(el("span", "views", views(v.views)), el("span", "", ago(v.ts)));
    if (isNew(v.ts)) meta.append(el("span", "new", "NEW"));
    meta.append(el("span", "", v.channel));
    a.append(img, title);
    if (v.ja) a.append(el("span", "ja", v.ja));
    a.append(meta);
    li.append(a);
    return li;
  }

  // 開催日は日本時間の日付(YYYY-MM-DD)なので文字列のまま比較できる
  const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(Date.now());
  const slash = (d) => d.replaceAll("-", "/");
  function eventItem(e) {
    const li = el("li"), a = link(e.url), meta = el("span", "meta"), [cls, label] = ORIGIN[e.origin];
    if (e.start) {
      const now = today();
      if (e.end >= now) meta.append(el("span", "new", e.start > now ? "開催予定" : "開催中"));
      meta.append(el("strong", "held", "開催 " + slash(e.start) + (e.end > e.start ? "〜" + slash(e.end).slice(e.end.slice(0, 4) === e.start.slice(0, 4) ? 5 : 0) : "")));
    } else {
      meta.append(el("span", "", e.origin === "video" ? ago(e.ts) + "に投稿" : dateFmt.format(e.ts * 1000) + " 掲載"));
    }
    meta.append(el("span", "kind kind--" + cls, label), el("span", "", e.kind === "meet" ? "オフ会・ミーティング" : "イベント"), el("span", "", e.source));
    a.append(meta, el("span", "title", e.title));
    li.append(a);
    return li;
  }

  const inRegion = (isJp, region) => region === "global" || (region === "jp") === isJp;
  function paint(name, items, build) {
    const list = $(name);
    list.replaceChildren(...items.slice(0, shown[name]).map(build));
    if (!items.length) list.append(el("li", "empty", "該当する情報はまだありません。"));
    $(name + "-count").textContent = items.length + "件";
    $(name + "-more").hidden = items.length <= shown[name];
  }
  function renderTopics() {
    if (!data) return;
    paint("topics", data.topics.filter((t) => inRegion(t.market === "jp", state.topicsRegion)).sort((a, b) => b.ts - a.ts), topicItem);
  }
  function renderEvents() {
    if (!data) return;
    // これから開催されるものを近い順に先頭へ、残りは新しい順
    const now = today(), upcoming = (e) => Boolean(e.end && e.end >= now);
    const key = (e) => (e.start ? Date.parse(e.start + "T00:00+09:00") / 1000 : e.ts);
    paint("events", (data.events || []).filter((e) => state.eventsKind === "all" || e.kind === state.eventsKind)
      .sort((a, b) => upcoming(b) - upcoming(a) || (upcoming(a) ? key(a) - key(b) : key(b) - key(a))), eventItem);
  }
  function renderVideos() {
    if (!data) return;
    const key = state.videosSort;
    paint("videos", data.videos.filter((v) => inRegion(v.region === "jp", state.videosRegion)).sort((a, b) => b[key] - a[key]), videoItem);
  }

  function reviewItem(r) {
    const li = el("li"), a = link(r.url), meta = el("span", "meta");
    meta.append(el("span", "mood mood--" + (r.mood || "none"), MOOD_LABEL[r.mood] || "判定なし"));
    meta.append(el("span", r.rating ? "score" : "", r.rating ? r.rating.toFixed(1) + " / 5" : r.mood ? "見出しから推定" : ""));
    const car = el("span", "meta");
    car.append(el("span", "gen", r.gen ? r.gen + "代目" + (r.gen === 16 && r.variant ? " " + VARIANT_LABEL[r.variant] : "") : "世代不明"),
      el("span", "", r.model));
    const src = el("span", "meta");
    src.append(el("span", "", r.source), el("time", "", r.date.slice(0, 7).replace("-", "/") + (r.rating ? "" : "頃")));
    a.append(meta, el("span", "title", r.title), car, src);
    li.append(a);
    return li;
  }
  const moodOk = (r) => state.mood === "all" || r.mood === state.mood;
  const genOk = (r, g) => g === "all" || (g === "unknown" ? !r.gen : r.gen === g);
  const variantOk = (r, v) => v === "all" || r.variant === v;
  function button(box, label, count, pressed, onClick) {
    const b = el("button", "", label);
    b.type = "button";
    b.append(el("small", "", count));
    b.setAttribute("aria-pressed", pressed);
    b.disabled = !count && !pressed;
    b.addEventListener("click", () => {
      onClick();
      save("crownwatch_state", state);
      shown.reviews = PAGE.reviews;
      const at = [...box.children].indexOf(b);
      renderReviews();
      box.children[at]?.focus();
    });
    box.append(b);
  }
  function renderReviews() {
    if (!data) return;
    const all = data.reviews || [];
    for (const id of ["reviews-mood", "reviews-gen", "reviews-variant"]) $(id).replaceChildren();
    const inScope = (r) => genOk(r, state.gen) && (state.gen !== 16 || variantOk(r, state.variant));
    for (const [v, label] of MOODS) {
      button($("reviews-mood"), label, all.filter((r) => inScope(r) && (v === "all" || r.mood === v)).length, state.mood === v, () => { state.mood = v; });
    }
    for (const g of GENS) {
      const label = g === "all" ? "全世代" : g === "unknown" ? "世代不明" : g === 16 ? "16代目（現行）" : g === 1 ? "初代" : g + "代目";
      button($("reviews-gen"), label, all.filter((r) => moodOk(r) && genOk(r, g)).length, state.gen === g, () => { state.gen = g; state.variant = "all"; });
    }
    $("reviews-variant").hidden = state.gen !== 16;
    for (const [v, label] of VARIANTS) {
      button($("reviews-variant"), label, all.filter((r) => r.gen === 16 && moodOk(r) && variantOk(r, v)).length, state.variant === v, () => { state.variant = v; });
    }
    paint("reviews", all.filter((r) => moodOk(r) && inScope(r)), reviewItem);
  }

  function segment(id, options, key, name, render) {
    const box = $(id);
    for (const [value, label] of options) {
      const b = el("button", "", label);
      b.type = "button";
      b.setAttribute("aria-pressed", state[key] === value);
      b.addEventListener("click", () => {
        state[key] = value;
        save("crownwatch_state", state);
        shown[name] = PAGE[name];
        for (const x of box.children) x.setAttribute("aria-pressed", x === b);
        render();
      });
      box.append(b);
    }
  }
  segment("topics-region", REGIONS, "topicsRegion", "topics", renderTopics);
  segment("events-kind", EVENT_KINDS, "eventsKind", "events", renderEvents);
  segment("videos-sort", SORTS, "videosSort", "videos", renderVideos);
  segment("videos-region", REGIONS, "videosRegion", "videos", renderVideos);
  $("topics-more").addEventListener("click", () => { shown.topics += PAGE.topics; renderTopics(); });
  $("events-more").addEventListener("click", () => { shown.events += PAGE.events; renderEvents(); });
  $("videos-more").addEventListener("click", () => { shown.videos += PAGE.videos; renderVideos(); });

  $("reviews-more").addEventListener("click", () => { shown.reviews += PAGE.reviews; renderReviews(); });

  // 歴代スペック(手作業で整備した静的データ)。3番目がtrueの行は、エンジンごとの値を①②…で対応づける
  const perEngine = (key) => (c) => {
    const values = c.engines.map((e) => e[key] || c[key]);
    return values.every((v) => v === values[0]) ? values[0] : values;
  };
  const electric = (key) => (c) => (c.engines.some((e) => e[key]) ? c.engines.map((e) => e[key] || "なし") : "なし");
  const each = (key) => (c) => c.engines.map((e) => e[key]);
  const SPEC_ROWS = [
    ["型式", each("type"), true],
    ["ボデーサイズ（mm）"],
    ["全長", (c) => c.length], ["全幅", (c) => c.width], ["全高", (c) => c.height],
    ["ホイールベース", (c) => c.wheelbase], ["トレッド（前／後）", (c) => c.tread],
    ["タイヤ"],
    ["タイヤサイズ", (c) => c.tire],
    ["エンジン"],
    ["エンジン型式", each("code"), true], ["形式", each("form"), true], ["排気量", each("cc"), true],
    ["最大出力 / 発生回転数", each("power"), true], ["最大トルク / 発生回転数", each("torque"), true],
    ["駆動系"],
    ["トランスミッション", perEngine("trans"), true], ["駆動方式", perEngine("drive"), true],
    ["電動系"],
    ["モーター型式", electric("motor"), true], ["モーター最大トルク", electric("motorTorque"), true],
    ["モーター最大出力", electric("motorPower"), true], ["駆動用バッテリー", electric("battery"), true],
  ];
  const genLabel = (g) => (g === 16 ? "16代目（現行）" : g === 1 ? "初代" : g + "代目");
  function specCell(value, numbered) {
    const td = el("td"), lines = [].concat(value);
    lines.forEach((v, i) => {
      const line = el("span", "line");
      if (numbered && lines.length > 1) line.append(el("b", "", String.fromCharCode(0x2460 + i)));
      line.append(el("span", v && v !== "なし" ? "" : "none", v || "—"));
      td.append(line);
    });
    return td;
  }
  function headCell(text, scope) {
    const th = el("th", "", text);
    th.scope = scope;
    return th;
  }
  function renderSpecs({ cars, sources, generations }) {
    const table = el("table"), thead = el("thead"), tbody = el("tbody");
    const row = (label, cells) => {
      const tr = el("tr");
      tr.append(headCell(label, "row"), ...cells);
      // 世代の切れ目に区切り線を入れる
      cells.forEach((cell, i) => { if (i && cars[i - 1].gen !== cars[i].gen) cell.className = "gen-start"; });
      return tr;
    };
    // 年代は世代ごとに1つにまとめ、ボデー形状から列を分ける
    const gens = el("tr");
    gens.append(headCell("年代", "row"));
    for (const g of new Set(cars.map((c) => c.gen))) {
      const th = headCell(null, "colgroup"), box = el("div", "gen-head");
      th.colSpan = cars.filter((c) => c.gen === g).length;
      if (gens.children.length > 1) th.className = "gen-start";
      box.append(el("strong", "", genLabel(g)), el("span", "", generations[g].years),
        el("span", "catch", "「" + generations[g].catchphrase + "」"));
      th.append(box);
      gens.append(th);
    }
    thead.append(gens, row("ボデー形状", cars.map((c) => {
      const th = headCell(c.body, "col");
      if (c.years) th.append(el("span", "", c.years));
      return th;
    })));
    for (const [label, get, numbered] of SPEC_ROWS) {
      if (get) {
        tbody.append(row(label, cars.map((c) => specCell(get(c), numbered))));
      } else {
        const tr = el("tr", "group"), fill = el("td");
        fill.colSpan = cars.length;
        tr.append(headCell(label, "row"), fill);
        tbody.append(tr);
      }
    }
    table.append(thead, tbody);
    $("specs").replaceChildren(table);
    $("specs-count").textContent = "歴代" + cars.length + "タイプ";
    const box = $("specs-notes"), src = box.querySelector("p");
    box.querySelector("ul").replaceChildren(...cars.filter((c) => c.note)
      .map((c) => el("li", "", genLabel(c.gen) + " " + c.body + "：" + c.note)));
    src.replaceChildren("出典：");
    sources.forEach(([label, url], i) => {
      const a = link(url);
      a.textContent = label;
      src.append(i ? "、" : "", a);
    });
    box.hidden = false;
  }
  fetch("data/specs.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
    .then((specs) => {
      renderSpecs(specs);
      try {
        window.CrownGraph.init(specs);
      } catch (e) { // グラフの不具合でSpecの表まで消さない
        console.error(e);
        $("graph").replaceChildren(el("p", "empty", "グラフを表示できませんでした。再読み込みしてください。"));
      }
    })
    .catch(() => {
      for (const id of ["specs", "graph"]) $(id).replaceChildren(el("p", "empty", "スペックを読み込めませんでした。再読み込みしてください。"));
    });

  async function refresh() {
    try {
      const r = await fetch("data/latest.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const next = await r.json();
      const changed = !data || next.generated_at !== data.generated_at;
      data = next;
      const stale = Date.now() / 1000 - data.generated_at > 12 * 3600;
      $("dot").className = "status__dot" + (stale ? " is-stale" : "");
      $("updated").textContent = timeFmt.format(data.generated_at * 1000) + " 更新" +
        (data.errors.length ? "(一部の取得元が応答なし)" : "");
      if (changed) { renderTopics(); renderEvents(); renderVideos(); renderReviews(); }
    } catch {
      $("dot").className = "status__dot is-error";
      $("updated").textContent = "データを読み込めませんでした。再読み込みしてください。";
    }
  }
  refresh();
  setInterval(refresh, REFRESH_MS);
})();
