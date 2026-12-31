"""②YouTube: 検索結果ページの ytInitialData から歴代クラウンの動画を収集する(APIキー不要)。

同じ動画プールを、フロント側で「最新順/アクセス数順」×「Global/日本/海外」に並べ替える。
YouTubeは閲覧言語に合わせてタイトルを自動翻訳するため、国の判定が曖昧な動画だけ
oEmbedで原題を確認する。
"""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

from .common import http_get, is_crown, now_ts

RECENT, POPULAR, DEFAULT = "&sp=EgIIBA%253D%253D", "&sp=CAM%253D", ""  # 今月 / 視聴回数順 / 関連度

_CORE = [
    ("トヨタ クラウン", "jp"), ("クラウン スポーツ エステート トヨタ", "jp"),
    ("Toyota Crown", "us"), ("Toyota Crown Signia", "us"), ("Toyota Crown 皇冠", "tw"),
]
_HERITAGE = [
    ("初代 トヨペット クラウン 観音開き", "jp"), ("歴代 クラウン トヨタ 旧車", "jp"),
    ("クラウン 130系 トヨタ", "jp"), ("クラウン 170系 アスリート", "jp"),
    ("ゼロクラウン 180系", "jp"), ("クラウン 200系 210系 アスリート", "jp"),
    ("クラウン 220系 試乗", "jp"), ("クラウン マジェスタ", "jp"),
    ("classic Toyota Crown history", "us"), ("Toyota Crown Athlete Majesta JDM", "us"),
    ("Toyota Crown S130 S150 Royal Saloon", "us"),
]
SEARCHES = [(q, m, sp) for q, m in _CORE for sp in (RECENT, POPULAR, DEFAULT)] + [
    (q, m, DEFAULT) for q, m in _HERITAGE
]

_LANG = {"jp": ("ja", "JP", "ja"), "us": ("en", "US", "en-US,en;q=0.9"), "tw": ("zh-TW", "TW", "zh-TW")}
_UNITS = [  # 長い表記から照合
    (r"mo(?:nth)?s?\b|[ヶかカ]月|個月", 2629800), (r"min(?:ute)?s?\b|m\b|分", 60),
    (r"h(?:ou)?rs?\b|h\b|時間|小時", 3600), (r"sec(?:ond)?s?\b|s\b|秒", 1),
    (r"w(?:ee)?ks?\b|w\b|週", 604800), (r"days?\b|d\b|日|天", 86400), (r"y(?:ea)?rs?\b|y\b|年", 31557600),
]
_KANA = re.compile(r"[ぁ-んァ-ヶ]")
_MUSIC = re.compile(r"vevo$|official (?:music )?(?:video|audio)|lyric|riddim", re.I)
MAX_VIDEOS = 600


def relative_seconds(text: str) -> int | None:
    """'1d ago' '3 weeks ago' '2 週間前' '1 か月前' '11 天前' → 経過秒。"""
    m = re.search(r"(\d+)\s*(.+)", text or "")
    if not m:
        return None
    for unit, sec in _UNITS:
        if re.match(unit, m.group(2)):
            return int(m.group(1)) * sec
    return None


def _views(text: str) -> int:
    m = re.search(r"\d[\d,]*", text or "")
    return int(m.group().replace(",", "")) if m else 0


def _renderers(node):
    if isinstance(node, dict):
        if "videoRenderer" in node:
            yield node["videoRenderer"]
        for v in node.values():
            yield from _renderers(v)
    elif isinstance(node, list):
        for v in node:
            yield from _renderers(v)


def _search(query: str, market: str, sp: str) -> list[dict]:
    hl, gl, accept = _LANG[market]
    url = f"https://www.youtube.com/results?search_query={quote(query)}&hl={hl}&gl={gl}{sp}"
    headers = {"Accept-Language": accept, "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+000"}
    for attempt in range(2):  # まれに空の結果が返るため1回だけ再試行
        m = re.search(r"var ytInitialData = ({.*?});</script>", http_get(url, headers).text)
        found = list(_renderers(json.loads(m.group(1)))) if m else []
        if found or attempt:
            break
        time.sleep(2)
    if not found:
        raise RuntimeError("検索結果が空")
    out, now = [], now_ts()
    for v in found:
        title = "".join(r.get("text", "") for r in v.get("title", {}).get("runs", []))
        channel = "".join(r.get("text", "") for r in v.get("ownerText", {}).get("runs", []))
        ago = relative_seconds(v.get("publishedTimeText", {}).get("simpleText", ""))
        if v.get("videoId") and title and ago is not None:  # ライブ配信等の日時なしは除外
            out.append({"id": v["videoId"], "title": title, "channel": channel, "market": market,
                        "views": _views(v.get("viewCountText", {}).get("simpleText", "")), "ts": now - ago})
    return out


def _original_title(video_id: str) -> str | None:
    try:
        url = f"https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={video_id}"
        return http_get(url, retries=0).json().get("title")
    except Exception:  # noqa: BLE001  埋め込み禁止動画は401
        return None


def _resolve(hits: list[dict]) -> dict:
    """同一動画の複数ヒットを統合し、日本/海外を判定する。"""
    v = dict(hits[0], views=max(h["views"] for h in hits))
    by = {h["market"]: h["title"] for h in hits}
    jp_kana = bool(_KANA.search(by.get("jp", "")))
    foreign = [t for m, t in by.items() if m != "jp"]
    if any(_KANA.search(t) for t in foreign) or _KANA.search(v["channel"]):
        v["region"] = "jp"
    elif "jp" in by and not jp_kana:
        v["region"] = "overseas"
    elif jp_kana and not foreign:
        v["region"] = "jp"
    elif not jp_kana:
        v["region"] = "overseas"
    else:  # 日本語検索では日本語題、海外検索では外国語題 → どちらかが自動翻訳
        title = _original_title(v["id"])
        v["region"] = "jp" if title and _KANA.search(title) else "overseas"
        v["title"] = title or foreign[0]
        return v
    kana_titles = [t for t in by.values() if _KANA.search(t)]
    v["title"] = kana_titles[0] if v["region"] == "jp" and kana_titles else (foreign or [v["title"]])[0]
    return v


def keep(v: dict) -> bool:
    return is_crown(v["title"]) and not _MUSIC.search(v["channel"]) and not _MUSIC.search(v["title"])


def fetch(previous: list[dict]) -> tuple[list[dict], list[str]]:
    errors: list[str] = []

    def run(s):
        try:
            return _search(*s)
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] youtube:{s}: {exc}")
            errors.append(f"youtube:{s[0]}")
            return []

    pool: dict[str, list[dict]] = {}
    with ThreadPoolExecutor(3) as ex:
        for result in ex.map(run, SEARCHES):
            for v in result:
                pool.setdefault(v["id"], []).append(v)
    known = {v["id"]: v for v in previous}
    merged = dict(known)
    for vid, hits in pool.items():
        if vid in known:  # 判定・投稿日時は初回(より細かい粒度)を維持し、再生数だけ更新
            merged[vid] = dict(known[vid], views=max(h["views"] for h in hits))
        else:
            v = _resolve(hits)
            v.pop("market", None)
            merged[vid] = v
    videos = [v for v in merged.values() if keep(v)]
    half = MAX_VIDEOS // 2  # 新しい順・再生数順それぞれの上位を残す
    ids = {v["id"] for key in ("ts", "views") for v in sorted(videos, key=lambda x: x[key], reverse=True)[:half]}
    return sorted((v for v in videos if v["id"] in ids), key=lambda x: x["ts"], reverse=True), errors
