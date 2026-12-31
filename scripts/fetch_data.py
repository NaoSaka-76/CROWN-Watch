"""CROWN Watch: トピックス・イベント・YouTube・口コミを収集し site/data/latest.json を生成する。

PREVIOUS_URL(公開中の latest.json)またはローカルの前回データを引き継いで蓄積するため、
一時的な取得失敗があっても画面が空にならない。
"""

from __future__ import annotations

import json
import os
from pathlib import Path

from sources import events, reviews, topics, translate, youtube
from sources.common import http_get, now_ts

OUT = Path(__file__).resolve().parent.parent / "site" / "data" / "latest.json"


def load_previous() -> dict:
    try:
        if url := os.environ.get("PREVIOUS_URL"):
            return http_get(url).json()
        return json.loads(OUT.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001  初回はデータなし
        print(f"[info] 前回データなし: {exc}")
        return {}


def main() -> None:
    prev = load_previous()
    topic_items, e1 = topics.fetch(prev.get("topics", []))
    videos, e2 = youtube.fetch(prev.get("videos", []))
    review_items, reviews_at, e3 = reviews.fetch(prev.get("reviews", []), prev.get("reviews_at", 0))
    event_items, events_at, e4 = events.fetch(prev.get("events", []), prev.get("events_at", 0))
    if not topic_items or not videos:
        raise SystemExit("データが空のため公開を中止します")
    known = {i["title"]: i["ja"] for i in prev.get("topics", []) + prev.get("videos", []) if i.get("ja")}
    translate.attach(topic_items + videos, known)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    data = {"generated_at": now_ts(), "errors": e1 + e2 + e3 + e4, "topics": topic_items, "videos": videos,
            "reviews": review_items, "reviews_at": reviews_at, "events": event_items, "events_at": events_at}
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"topics={len(topic_items)} events={len(event_items)} videos={len(videos)} reviews={len(review_items)} errors={len(e1 + e2 + e3 + e4)}")


if __name__ == "__main__":
    main()
