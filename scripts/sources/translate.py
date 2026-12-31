"""外国語見出しの和訳。複数見出しを1リクエストにまとめ、結果はlatest.jsonに蓄積して再利用する。"""

from __future__ import annotations

import re
import time
from urllib.parse import quote

from .common import http_get

_KANA = re.compile(r"[ぁ-んァ-ヶ]")
URL = "https://translate.googleapis.com/translate_a/single?client=gtx&sl={sl}&tl=ja&dt=t&q={q}"
BATCH = 15
MAX_BATCHES = 40


def _lang(title: str) -> str:
    return "zh-TW" if re.search(r"[一-鿿]", title) else "auto"


def attach(items: list[dict], known: dict[str, str]) -> None:
    """itemsに "ja" を付与する。失敗した分は次回の実行で補完される。"""
    todo: dict[str, list[str]] = {}
    for i in items:
        i.pop("ja", None)
        title = i["title"]
        if _KANA.search(title):
            continue
        if title in known:
            i["ja"] = known[title]
        elif title not in todo.setdefault(_lang(title), []):
            todo[_lang(title)].append(title)
    batches = [(sl, t[n : n + BATCH]) for sl, t in todo.items() for n in range(0, len(t), BATCH)]
    for sl, titles in batches[:MAX_BATCHES]:
        try:
            clean = [re.sub(r"\s+", " ", t) for t in titles]
            data = http_get(URL.format(sl=sl, q=quote("\n".join(clean))), retries=1).json()
            lines = "".join(c[0] or "" for c in data[0]).split("\n")
            if len(lines) != len(titles):  # 行対応が崩れた場合は誤訳表示を避けて捨てる
                continue
            known.update({t: ja.strip() for t, ja in zip(titles, lines) if ja.strip() and ja.strip() != t})
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] translate: {exc}")
            break
        time.sleep(0.4)
    for i in items:
        if i["title"] in known and not _KANA.search(i["title"]):
            i["ja"] = known[i["title"]]
