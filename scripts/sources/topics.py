"""①最新トピックス: トヨタ公式 / 日・台・米の販売店公式 / メディア。

kind   : official(メーカー・現地法人) / dealer(販売店) / media
market : jp / us / tw / other  … フロントの「日本」= jp、「海外」= それ以外
"""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html import unescape

import feedparser

from .common import google_news, http_get, is_crown, normalize_title, now_ts, to_ts

DAY = 86400
MAX_AGE = {"official": 730 * DAY, "dealer": 365 * DAY, "media": 120 * DAY}

# Google Newsに実際に収録されていることを確認済みの販売店公式ドメイン(2026-12-31)
JP_DEALERS = [
    ["toyota-mobi-tokyo.co.jp"],
    ["aichi-toyota.jp"],
    ["toyota-mobility-kanagawa.jp", "toyota-dealer.jp"],
    ["osaka-toyopet.jp", "hyogotoyota.co.jp", "kobetoyopet.com", "saitamatoyota.co.jp"],
    ["chibatoyota.co.jp", "shizuokatoyota.co.jp", "fukuoka-toyota.jp", "hiroshima-toyota.co.jp"],
]
US_DEALERS = [
    ["longotoyota.com", "toyotaofnorthcharlotte.com", "toyotaofcedarpark.com", "toyotaoforlando.com",
     "toyotaofnaperville.com", "toyotaofdallas.com"],
    ["toyotaofseattle.com", "toyotaofdecatur.com", "sunrisetoyota.com", "toyotaofelcajon.com", "mossytoyota.com"],
    ["kendalltoyota.com", "jimhudsontoyota.com", "toyotaofbraintree.com", "herbchambers.com",
     "rosevilletoyota.com", "wilsonvilletoyota.com"],
    ["toyotaofclermont.com", "andymohrtoyota.com", "oxmoortoyota.com", "lexingtontoyota.com",
     "serratoyota.com"],
]


def _sites(domains: list[str]) -> str:
    return "(" + " OR ".join(f"site:{d}" for d in domains) + ")"


# (クエリ, ロケール, kind, market)
QUERIES: list[tuple[str, str, str, str]] = [
    ("クラウン site:global.toyota", "jp", "official", "jp"),
    ("クラウン site:toyota.jp", "jp", "official", "jp"),
    ("クラウン site:toyotatimes.jp", "jp", "official", "jp"),
    ("Crown site:global.toyota/en", "us", "official", "other"),
    ('"Toyota Crown" site:pressroom.toyota.com', "us", "official", "us"),
    ('"Crown Signia" site:pressroom.toyota.com', "us", "official", "us"),
    ("CROWN site:toyota.com.tw", "tw", "official", "tw"),
    ("CROWN site:hotaimotor.com.tw", "tw", "official", "tw"),
    *[("クラウン " + _sites(d), "jp", "dealer", "jp") for d in JP_DEALERS],
    *[("Toyota Crown " + _sites(d), "us", "dealer", "us") for d in US_DEALERS],
    ("クラウン トヨタ when:7d", "jp", "media", "jp"),
    ("クラウン トヨタ when:60d", "jp", "media", "jp"),
    ("クラウン トヨタ (試乗 OR 改良 OR 発売 OR 特別仕様車) when:60d", "jp", "media", "jp"),
    ('"THE CROWN" トヨタ when:120d', "jp", "media", "jp"),
    ('"Toyota Crown" when:60d', "us", "media", "us"),
    ('"Crown Signia" when:120d', "us", "media", "us"),
    ("Toyota Crown when:120d", "tw", "media", "tw"),
    ("CROWN 和泰汽車 when:120d", "tw", "media", "tw"),
    ('"Toyota Crown" when:120d', "ae", "media", "other"),
]

# ニュースではないページ(部品・在庫・中古車リスト・諸元/装備カタログ)
_NOISE = re.compile(
    r"for sale|\blisting\b|\bparts?\b|brackets|bumper|\btrim -|inventory|in-transit|certified|\bused\b"
    r"|^new (?:\S+ ){0,6}20\d\d|toyota toyota|specs & service|\block &|brake light|engine light|alignment|air filter|pre-owned|oil change|[<＜]画像|画像ギャラリー|coolant|tire pressure|digital showroom|lease deals|toyota crown(?: signia)? (?:research )?in [a-z .]+, [a-z]{2}\b|museum: collection|\b[A-HJ-NPR-Z0-9]{17}\b"
    r"|主要諸元|諸元表|室内空間|走行性能|価格・グレード|\| ?(?:特長|デザイン|アップグレード|機能|安全)|車種ページ"
    r"|試乗車一覧|認定中古車|アウトレット|入庫|入荷|中古車.*情報|旧車情報|グレード比較！.*中古車相場|のレビュー$",
    re.I,
)
_LISTING_SOURCES = re.compile(r"carsales|auto ?trader nz|toyota parts", re.I)
# タイトルが車名だけ = 商品カタログページ
_BARE_NAME = re.compile(
    r"^(?:(?:new )?20\d\d )?(?:トヨタ|toyota)?\s*(?:クラウン|crown)\s*"
    r"(?:[（(][^）)]*[）)]|sport|crossover|signia|sedan|estate|ラインナップ)?\s*(?:ハイブリッド|limited|xle|platinum|nightshade)?"
    r"(?:\s*\|.*(?:toyota|トヨタ).*)?$",
    re.I,
)
_OFFICIAL_SOURCES = re.compile(r"トヨタ自動車株式会社|^toyota\.jp$|トヨタイムズ|Toyota USA Newsroom|TOYOTA TAIWAN|和泰汽車官網", re.I)


_SITE_SUFFIX = re.compile(
    r"\s*[|｜]\s*(?:トヨタ\s*[|｜]\s*グローバルニュースルーム|トヨタ自動車WEBサイト|TOYOTA TAIWAN|CARNEWS)\s*$", re.I
)


def keep(item: dict) -> bool:
    title = item["title"]
    if not is_crown(title) or _NOISE.search(title) or _LISTING_SOURCES.search(item["source"]):
        return False
    if item["kind"] != "media" and _BARE_NAME.match(title.strip()):
        return False
    return now_ts() - item["ts"] <= MAX_AGE[item["kind"]]


def _google(q: tuple[str, str, str, str]) -> list[dict]:
    query, locale, kind, market = q
    out = []
    for item in google_news(query, locale):
        item.update(kind=kind, market=market)
        if kind == "media" and _OFFICIAL_SOURCES.search(item["source"]):
            item["kind"] = "official"
        out.append(item)
    return out


def _toyota_rss(lang: str, market: str) -> list[dict]:
    """トヨタ自動車グローバルニュースルームの公式RSS(直接取得)。"""
    feed = feedparser.parse(http_get(f"https://global.toyota/export/{lang}/allnews_rss.xml").content)
    out = []
    for e in feed.entries:
        ts = to_ts(e.get("published", ""))
        if ts:
            out.append({
                "title": e.title, "url": e.link, "ts": ts, "kind": "official", "market": market,
                "source": "トヨタ自動車 ニュースルーム" if lang == "jp" else "Toyota Global Newsroom",
            })
    return out


_TW_ITEM = re.compile(r'href="(news_detail\.aspx\?id=\d+)".*?class="offers-title">(.*?)</h2>', re.S)
_TW_DATE = re.compile(r'class="date">\s*(\d{4})\.(\d{1,2})\.(\d{1,2})')


def _toyota_taiwan() -> list[dict]:
    """TOYOTA TAIWAN(和泰汽車)公式ニュース一覧。日付は詳細ページから取得する。"""
    base = "https://www.toyota.com.tw/"
    out = []
    for path, raw in _TW_ITEM.findall(http_get(base + "news.aspx").text):
        title = unescape(re.sub(r"<[^>]+>", "", raw)).strip()
        if not is_crown(title):
            continue
        m = _TW_DATE.search(http_get(base + path).text)
        if m:
            dt = datetime(*map(int, m.groups()), tzinfo=timezone(timedelta(hours=8)))
            out.append({"title": title, "url": base + path, "source": "TOYOTA TAIWAN",
                        "ts": int(dt.timestamp()), "kind": "official", "market": "tw"})
    return out


_PRIORITY = {"official": 0, "dealer": 1, "media": 2}


def merge(items: list[dict]) -> list[dict]:
    """フィルタ → 同一記事の統合(公式を優先、直リンクを優先) → 新しい順。"""
    best: dict[str, dict] = {}
    for item in items:
        item["title"] = _SITE_SUFFIX.sub("", item["title"])
        if not keep(item):
            continue
        key = ("jp:" if item["market"] == "jp" else "ov:") + normalize_title(item["title"])
        cur = best.get(key)
        rank = lambda i: (_PRIORITY[i["kind"]], "news.google.com" in i["url"], i["market"] == "other", i["ts"])  # noqa: E731
        if cur is None or rank(item) < rank(cur):
            best[key] = item
    return sorted(best.values(), key=lambda i: i["ts"], reverse=True)


def fetch(previous: list[dict]) -> tuple[list[dict], list[str]]:
    jobs = [(f"news:{q[0]}", lambda q=q: _google(q)) for q in QUERIES]
    jobs += [
        ("global.toyota/jp RSS", lambda: _toyota_rss("jp", "jp")),
        ("global.toyota/en RSS", lambda: _toyota_rss("en", "other")),
        ("toyota.com.tw", _toyota_taiwan),
    ]
    errors: list[str] = []

    def run(job):
        name, fn = job
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001  1ソースの失敗で全体を止めない
            print(f"[warn] {name}: {exc}")
            errors.append(name)
            return []

    with ThreadPoolExecutor(5) as ex:
        fresh = [i for result in ex.map(run, jobs) for i in result]
    return merge(fresh + previous), errors
