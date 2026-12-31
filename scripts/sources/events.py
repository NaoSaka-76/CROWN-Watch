"""イベント: 販売店・公式のイベントと、オーナーのオフ会・ミーティング。

kind   : event(販売店・公式などの催し) / meet(オフ会・ミーティング)
origin : official / dealer / media / video / sns
start, end : 見出しから読み取れた開催日(YYYY-MM-DD)。読み取れなければ付けない

X・Facebook・みんカラは規約で自動取得が制限されているため巡回しない。画面には検索リンクを置き、
個別に確認できた投稿だけを MANUAL に手作業で載せる。
"""

from __future__ import annotations

import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html import unescape

from . import youtube
from .common import google_news, http_get, is_crown, normalize_title, now_ts
from .topics import JP_DEALERS, _sites

INTERVAL = 3 * 3600  # 更新頻度の低い情報なので、取得は3時間に1回に抑える
MAX_AGE = 3 * 365 * 86400
JST = timezone(timedelta(hours=9))

MANUAL = [
    {"title": "【THE CROWN OWNERS MEETING 2026】トヨタ博物館にクラウン約100台が集合",
     "url": "https://x.com/TOYOTA_AM/status/2035295357102698672", "source": "トヨタ博物館（X）",
     "ts": 1774623600, "kind": "meet", "origin": "sns", "start": "2026-03-28", "end": "2026-03-28"},
]

_EVENT_WORDS = "(試乗会 OR 展示会 OR 体験会 OR フェア OR イベント OR 開催)"
QUERIES = [  # (クエリ, ロケール, origin)
    (f"クラウン トヨタ {_EVENT_WORDS} when:1y", "jp", "media"),
    ("クラウン トヨタ (オフ会 OR ミーティング OR オーナーズクラブ OR 全国大会) when:2y", "jp", "media"),
    ("クラウン トヨタ (お披露目 OR 展示イベント OR 実車展示) when:90d", "jp", "media"),
    ('"THE CROWN" トヨタ (イベント OR 開催 OR ミーティング) when:1y', "jp", "media"),
    ('"Toyota Crown" ("car meet" OR "owners club" OR meetup OR "car show") when:2y', "us", "media"),
    *[(f"クラウン {_EVENT_WORDS[:-1]} OR ミーティング OR MEETING) {_sites(d)}", "jp", "dealer") for d in JP_DEALERS],
]
VIDEO_SEARCHES = [
    ("クラウン オフ会", "jp", ""), ("クラウン ミーティング 搬入 OR 搬出", "jp", ""),
    ("クラウン オーナーズミーティング トヨタ", "jp", ""), ("Toyota Crown car meet Japan", "us", ""),
]

_MEET = re.compile(
    r"オフ会|オフミ|ミーティング|オーナーズクラブ|撮影会|crown (?:only )?meet(?:ing|up)?\b|owners?['’]?s? (?:club|meet)"
    r"|car meet|meetup|\bmeeting\b", re.I)
_EVENT = re.compile(
    r"試乗会|展示会|内覧会|体験会|展示イベント|フェア|イベント|フェス|キャンペーン|ワークショップ|トークショー|水素祭|開催"
    r"|lifestyle session|caravan|car show", re.I)
_WITH_DATE_ONLY = re.compile(r"お披露目|限定企画|展示")  # 開催日が書かれている場合だけイベントとみなす
_NOISE = re.compile(
    r"中古|試乗車一覧|試乗記|レビュー|徹底比較|違いを解説|室内空間|主要諸元|アルバム|ツアー|クラウン賞|リコール|買取|査定|価格・グレード|イタリア|を発表$", re.I)

_FULL = re.compile(r"(20\d\d)\s*[年./]\s*(\d{1,2})\s*[月./]\s*(\d{1,2})日?")
_PART = re.compile(r"(?<!\d)(\d{1,2})月\s*(\d{1,2})日")
_UNTIL = re.compile(r"^[^0-9]{0,6}(?:(\d{1,2})月)?\s*(\d{1,2})日")


def _day(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def event_dates(title: str, ts: int) -> tuple[date, date] | None:
    """見出しの開催日。年がなければ掲載日に最も近い年を補う。発売日などは対象外。"""
    text = unicodedata.normalize("NFKC", title)
    posted = datetime.fromtimestamp(ts, JST).date()
    if m := _FULL.search(text):
        start = _day(*map(int, m.groups()))
    elif m := _PART.search(text):
        mo, d = map(int, m.groups())
        years = [c for y in (-1, 0, 1) if (c := _day(posted.year + y, mo, d))]
        start = min(years, key=lambda c: abs((c - posted).days - 20), default=None)
    else:
        return None
    rest = text[m.end():]
    if start is None or re.match(r".{0,6}(?:発売|発表|改良)", rest):
        return None
    end = start
    if u := _UNTIL.match(rest):
        end = _day(start.year, int(u.group(1) or start.month), int(u.group(2))) or start
    return start, max(start, end)


def classify(item: dict) -> dict | None:
    """イベントなら kind と開催日を付けて返す。無関係なら None。"""
    title = item["title"]
    if not is_crown(title) or _NOISE.search(title):
        return None
    dates = event_dates(title, item["ts"])
    if _MEET.search(title):
        kind = "meet"
    elif item["origin"] != "video" and (_EVENT.search(title) or (dates and _WITH_DATE_ONLY.search(title))):
        kind = "event"
    else:
        return None
    out = {k: item[k] for k in ("title", "url", "source", "ts", "origin")} | {"kind": kind}
    if dates:
        out["start"], out["end"] = (d.isoformat() for d in dates)
    return out


def _news(q: tuple[str, str, str]) -> list[dict]:
    query, locale, origin = q
    items = google_news(query, locale)
    for i in items:
        i["origin"] = "official" if re.search(r"^toyota\.jp$|トヨタ自動車株式会社", i["source"]) else origin
    return items


def _videos(search: tuple[str, str, str]) -> list[dict]:
    return [{"title": v["title"], "url": "https://www.youtube.com/watch?v=" + v["id"], "source": v["channel"],
             "ts": v["ts"], "origin": "video"} for v in youtube._search(*search) if youtube.keep(v)]


_BASE = "https://toyota.jp"
_CARD = re.compile(
    r'<a[^>]*href="(/info/crown_brand/[^"?]+)[^"]*"[^>]*class="blog-main-visual__inner".*?blog-main-visual__title">(.*?)</div>'
    r'|<a class="articles-grid__item" href="(/info/crown_brand/[^"?]+)[^"]*">(.*?)</a>', re.S)
_REPORT_DATE = re.compile(r">\s*(20\d\d)\.(\d{1,2})\.(\d{1,2})\s*<")


def _page(url: str) -> str:
    resp = http_get(url)
    resp.encoding = "utf-8"
    return resp.text


def _official(known: dict[str, dict]) -> list[dict]:
    """クラウン公式サイトのイベント一覧。日付は各ページから取り、取得済みのページは再取得しない。"""
    cards = {}
    for p1, t1, p2, t2 in _CARD.findall(_page(_BASE + "/info/crown_brand/event/")):
        title = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", t1 or t2))).strip()
        cards.setdefault(_BASE + (p1 or p2), title)
    if not cards:
        raise RuntimeError("イベント一覧の構造が変わった可能性")
    out = []
    for url, title in cards.items():
        if url in known:
            out.append(known[url])
        elif _NOISE.search(title):
            continue
        elif m := _REPORT_DATE.search(_page(url)):
            day = _day(*map(int, m.groups()))
            if day:
                ts = int(datetime(day.year, day.month, day.day, tzinfo=JST).timestamp())
                kind = "meet" if _MEET.search(title) else "event"
                out.append({"title": title, "url": url, "source": "toyota.jp", "ts": ts, "origin": "official", "kind": kind})
    return out


_PRIORITY = {"official": 0, "dealer": 1, "sns": 1, "media": 2, "video": 3}


def when(item: dict) -> int:
    """並べ替え用の時刻。開催日があれば開催日、なければ掲載日。"""
    if item.get("start"):
        return int(datetime.fromisoformat(item["start"]).replace(tzinfo=JST).timestamp())
    return item["ts"]


def merge(items: list[dict]) -> list[dict]:
    best: dict[str, dict] = {}
    for i in items:
        if now_ts() - when(i) > MAX_AGE:
            continue
        key = normalize_title(i["title"])[:28]
        cur = best.get(key)
        if cur is None or (_PRIORITY[i["origin"]], i["ts"]) < (_PRIORITY[cur["origin"]], cur["ts"]):
            best[key] = i
    return sorted(best.values(), key=when, reverse=True)


def fetch(previous: list[dict], fetched_at: int) -> tuple[list[dict], int, list[str]]:
    if previous and now_ts() - fetched_at < INTERVAL:
        return previous, fetched_at, []
    known = {i["url"]: i for i in previous}
    # 規則を変えたときに過去分にも反映されるよう、公式一覧と手作業分以外は判定し直す
    fresh = [i for i in previous if i["origin"] == "official" and i["source"] == "toyota.jp"]
    raw = [i for i in previous if i not in fresh and i["origin"] != "sns"]
    jobs = [(f"events:{q[0][:40]}", lambda q=q: _news(q)) for q in QUERIES]
    jobs += [(f"events-youtube:{s[0]}", lambda s=s: _videos(s)) for s in VIDEO_SEARCHES]
    errors: list[str] = []

    def run(job):
        name, fn = job
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001  1ソースの失敗で全体を止めない
            print(f"[warn] {name}: {exc}")
            errors.append(name)
            return []

    with ThreadPoolExecutor(4) as ex:
        for result in ex.map(run, jobs):
            for i in result:  # 動画の投稿日は「1年前」等の概算なので、最初に得た値を保つ
                raw.append(known.get(i["url"], i) if i["origin"] == "video" else i)
    fresh += run(("events:toyota.jp", lambda: _official(known)))
    fresh += [c for i in raw if (c := classify(i))]
    return merge(MANUAL + fresh), now_ts(), errors
