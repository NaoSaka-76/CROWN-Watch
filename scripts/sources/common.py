"""共通ヘルパー: HTTP取得(再試行つき)、Google News RSS、CROWN関連判定、重複排除。"""

from __future__ import annotations

import random
import re
import time
import unicodedata
import urllib.parse
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import feedparser
import requests

USER_AGENT = "Mozilla/5.0 (compatible; CrownWatchDashboardBot/1.0)"
TIMEOUT = 15
_TRANSIENT = {429, 500, 502, 503, 504}

LOCALES = {
    "jp": ("ja", "JP", "JP:ja"),
    "us": ("en-US", "US", "US:en"),
    "tw": ("zh-TW", "TW", "TW:zh-Hant"),
    "ae": ("en-AE", "AE", "AE:en"),
}


def http_get(url: str, headers: dict | None = None, retries: int = 2) -> requests.Response:
    """429/5xx・接続エラーを指数バックオフで再試行するGET。"""
    for attempt in range(retries + 1):
        try:
            resp = requests.get(url, headers={"User-Agent": USER_AGENT, **(headers or {})}, timeout=TIMEOUT)
            if resp.status_code not in _TRANSIENT or attempt == retries:
                resp.raise_for_status()
                return resp
        except (requests.ConnectionError, requests.Timeout):
            if attempt == retries:
                raise
        time.sleep(2 * 2**attempt + random.random())
    raise RuntimeError("unreachable")


def to_ts(rfc822: str) -> int | None:
    try:
        dt = parsedate_to_datetime(rfc822)
    except (TypeError, ValueError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return int(dt.timestamp())


_CROWN = re.compile(r"crown|クラウン|皇冠", re.I)
# 「クラウン」を含むがトヨタ車ではないもの
_NOT_CROWN = re.compile(
    r"クラウンプラザ|crowne? plaza|crown (?:prince|princess|jewel|royal|victoria|vic\b|castle|court|estate winery|melbourne)"
    r"|トリプルクラウン|triple crown|クラウン製菓|クラウンレコード|歯科|セラミック",
    re.I,
)


def is_crown(title: str) -> bool:
    return bool(_CROWN.search(title)) and not _NOT_CROWN.search(title)


def normalize_title(title: str) -> str:
    """全角/半角・記号の揺れを吸収した重複判定キー。"""
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", title)).lower()


def google_news(query: str, locale: str, limit: int = 100) -> list[dict]:
    hl, gl, ceid = LOCALES[locale]
    url = f"https://news.google.com/rss/search?q={urllib.parse.quote(query)}&hl={hl}&gl={gl}&ceid={ceid}"
    feed = feedparser.parse(http_get(url).content)
    items = []
    for e in feed.entries[:limit]:
        source = e.get("source", {}).get("title", "") or "Google News"
        title = e.get("title", "").strip()
        if title.endswith(" - " + source):
            title = title[: -len(" - " + source)].strip()
        ts = to_ts(e.get("published", ""))
        if title and ts:
            items.append({"title": title, "url": e.get("link", ""), "source": source, "ts": ts})
    return items


def now_ts() -> int:
    return int(datetime.now(timezone.utc).timestamp())
