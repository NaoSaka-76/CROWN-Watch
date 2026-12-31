(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const REGIONS = [["global", "Global"], ["jp", "日本"], ["overseas", "海外"]];
  const SORTS = [["ts", "最新順"], ["views", "アクセス数順"]];
  const KIND = { official: "トヨタ公式", dealer: "販売店公式", media: "メディア" };
  const MARKET = { jp: "日本", us: "米国", tw: "台湾", other: "その他海外" };
  const PAGE = { topics: 25, videos: 24 };
  const REFRESH_MS = 10 * 60 * 1000;

  let data = null;
  const state = load("crownwatch_state", { topicsRegion: "global", videosRegion: "global", videosSort: "ts" });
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
  function renderVideos() {
    if (!data) return;
    const key = state.videosSort;
    paint("videos", data.videos.filter((v) => inRegion(v.region === "jp", state.videosRegion)).sort((a, b) => b[key] - a[key]), videoItem);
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
  segment("videos-sort", SORTS, "videosSort", "videos", renderVideos);
  segment("videos-region", REGIONS, "videosRegion", "videos", renderVideos);
  $("topics-more").addEventListener("click", () => { shown.topics += PAGE.topics; renderTopics(); });
  $("videos-more").addEventListener("click", () => { shown.videos += PAGE.videos; renderVideos(); });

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
      if (changed) { renderTopics(); renderVideos(); }
    } catch {
      $("dot").className = "status__dot is-error";
      $("updated").textContent = "データを読み込めませんでした。再読み込みしてください。";
    }
  }
  refresh();
  setInterval(refresh, REFRESH_MS);
})();
