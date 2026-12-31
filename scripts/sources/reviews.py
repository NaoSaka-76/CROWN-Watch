"""③口コミ: オーナー等の口コミを ポジティブ/ネガティブ、世代、現行モデルのタイプに分類する。

取得方針(2026-12-31に各サイトの規約とrobots.txtを確認):
  - カーセンサー: 自動取得の禁止条項なし。文章の複製は禁止のため、評価点・モデル期間・見出しと
    リンクだけを保存し、本文・投稿者名は保存しない。1日1回、間隔を空けて一部ページのみ取得する。
  - carview! / 価格.com / グーネット: サイトへは直接アクセスせず、Google Newsの見出しとリンクのみ。
  - みんカラ(規約で自動取得を禁止)、Edmunds / Cars.com / KBB(アクセス拒否)は対象外。
"""

from __future__ import annotations

import re
import time
from concurrent.futures import ThreadPoolExecutor
from html import unescape

from .common import google_news, http_get, normalize_title, now_ts

INTERVAL = 20 * 3600  # 1日1回程度
MAX_REVIEWS = 1500
_BASE = "https://www.carsensor.net"
_SLUGS = ["crown", "crown_crossover", "crown_sport", "crown_estate", "crown_athlete", "crown_roy",
          "crown_hybrid", "crown_majesta", "crown_sedan", "crown_wgn"]
_PAGES = ["", "?SORT=1A"]  # 新しい順 + 評価の低い順(各1ページ)。これに世代別ページ(F001/等)を加える

# 世代の開始年月(初代1955年〜16代目2022年)
_STARTS = [195501, 196209, 196709, 197102, 197410, 197909, 198308, 198709, 199110, 199508,
           199909, 200312, 200802, 201212, 201806, 202207]
# 型式・通称(系) → 世代
_KEI = {"12": 7, "13": 8, "14": 9, "15": 10, "17": 11, "18": 12, "20": 13, "21": 14, "22": 15}
_VARIANTS = [("crossover", "クロスオーバー"), ("sport", "スポーツ"), ("estate", "エステート"), ("sedan", "セダン")]


def generation_by_month(yyyymm: int) -> int | None:
    n = sum(yyyymm >= s for s in _STARTS)
    return n or None


def classify(model: str, month: int | None, text: str) -> tuple[int | None, str | None]:
    """(世代, 現行タイプ)。根拠がない場合は None(=判別不能)のままにする。

    model: 車種名 / month: モデル期間・年式(YYYYMM) / text: 見出し
    """
    paren = re.search(r"クラウン\s*[（(](クロスオーバー|スポーツ|エステート|セダン)[）)]", model)
    variant = next((k for k, ja in _VARIANTS if ja in model), None)
    if paren or variant in ("crossover", "sport"):  # この名称は16代目にしか存在しない
        return 16, variant
    if month and month >= _STARTS[-1]:
        return 16, variant or ("sedan" if month >= 202311 else None)
    if variant == "sedan":
        # 1995年以降の旧「クラウンセダン」は教習車・業務用の独自系統で、何代目とは言えない
        return (8 if month and 198709 <= month < 199110 else None), None
    if variant == "estate":
        return 11, None  # 旧クラウンエステートは11代目(170系)のみ
    if month:
        return generation_by_month(month), None
    if len(text) > 28:  # 長い題名は他世代との比較や乗り換え元の話が多く、根拠にならない
        return None, None
    m = re.search(r"([1-9]|1[0-6])\s*代目", text)
    if m:
        return int(m.group(1)), None
    if "ゼロクラ" in text:
        return 12, None
    m = re.search(r"(?:(?<!\d)|[A-Z]S)(1[234578]|2[012])(?:0?系|0?クラウン|(?<=S\d\d)\d)", text)
    return (_KEI[m.group(1)] if m else None), None


_POS = re.compile(
    r"最高|最強|素晴らし|満足|良い|よい|いい(?:車|クルマ|ね)|快適|流石|さすが|かっこい|カッコい|カッコ良|格好良|抜群|安心|安定感"
    r"|おすすめ|オススメ|お勧め|好き|楽し|美し|静か|疲れにく|疲れない|乗りやす|名車|感動|ベストバイ|正解|念願|大人のクラウン"
    r"|惚れ|憧れ|上質|極上|完璧|気に入|末長く|まだまだ現役|歴史と伝統|躍動感|傑作|いいところ|良いところ|いいです|癒し|高級感|魅力|落ち着い|平均点以上|買って良かっ|信頼"
)
_NEG = re.compile(
    r"がっかり|ガッカリ|残念|最悪|不満|後悔|悪い|ダメ|駄目|酷い|ひどい|故障|酔いしやす|うるさ|期待外れ|期待はずれ|いまいち|イマイチ"
    r"|微妙|物足り|高すぎ|狭い|狭く|安っぽ|失敗|欠陥|不具合|使いにく|乗りにく|古臭|やめた|壊れ|割れます|馬鹿|パンチ不足|迷走|重たい|好きになれな"
)
_NOT_NEG = re.compile(r"(?:不満|文句|故障|不具合|後悔)(?:は|も|が)?(?:特に)?(?:無|な[しい])|悪くない|(?:不満|後悔)(?:は|も)?(?:あり|し)ません|壊れない|壊れにく")
_NOT_POS = re.compile(r"(?:良|よ)くない|満足(?:でき|し)(?:ない|ません)|好きではない|魅力(?:が|は|も)?(?:無|な[いし])")
_MIXED = re.compile(r"(?:以外|だけ)は")


def headline_sentiment(title: str) -> str | None:
    """見出しだけからの推定。根拠語がない・両方ある場合は None(判定なし)。"""
    if _MIXED.search(title):  # 「○○以外はいい車」等
        return None
    pos = bool(_POS.search(_NOT_POS.sub("", title))) or bool(_NOT_NEG.search(title))
    neg = bool(_NEG.search(_NOT_NEG.sub("", title))) or bool(_NOT_POS.search(title))
    return None if pos == neg else "pos" if pos else "neg"


def _tag(tag: str, text: str) -> str:
    m = re.search(tag, text, re.S)
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", "", m.group(1)))).strip() if m else ""


def parse_carsensor(html: str) -> list[dict]:
    """一覧ページと世代別ページは書式が異なるため、両方に対応する。"""
    out = []
    for block in re.split(r'class="carReview__heading"|(?=<h2 class="review_t )', html)[1:]:
        link = re.search(r'href="(/catalog/toyota/crown[a-z_]*/review/\d+/)', block)
        date = re.search(r"投稿日(?:：<span>)?(\d+)年(\d+)月(\d+)日", block)
        rating = re.search(r'(?:evaluationWrap__contents__point"><span>|hyokaMainCount star">)([\d.]+)', block)
        period = re.search(r"モデル</t[hd]>\s*<td[^>]*>\s*(\d{4})/(\d+)", block)
        if not (link and date and rating):
            continue
        title = _tag(r"(?:carReview__heading__title|review_t [^>]*)\">(.*?)</h2>", block) or "（無題）"
        model = _tag(r'(?:media__body__title">|<p><span class="fs10">)(.*?)</p>', block).replace("トヨタ", "").strip()
        month = int(period.group(1)) * 100 + int(period.group(2)) if period else None
        gen, variant = classify(model, month, title)
        score = float(rating.group(1))
        y, mo, d = map(int, date.groups())
        out.append({
            "title": title[:80], "url": _BASE + link.group(1), "source": "カーセンサー", "model": model,
            "gen": gen, "variant": variant, "rating": score, "date": f"{y}-{mo:02}-{d:02}",
            "mood": "pos" if score >= 4 else "neg" if score <= 2 else "mid",
        })
    return out


_MODEL = (r"(クラウン\s?(?:[（(][^）)]+[）)]|アスリート|ロイヤル|マジェスタ|ハイブリッド|エステート|ワゴン|セダン|クロスオーバー|スポーツ)?"
          r"(?:\s?ハイブリッド)?)")
_CARVIEW = re.compile(r"^『(.+)』\s*トヨタ\s*" + _MODEL + r".*さんのレビュー$")
_KAKAKU = re.compile(r"^『(.+)』\s*トヨタ\s*" + _MODEL + r"\s*(\d{4})年モデル.*さんのレビュー評価・評判$")
_GOO = re.compile(r"^" + _MODEL + r"[（(]トヨタ[）)]の口コミ・評価：(.+?)（(?:(\d{4})年(\d+)月|不明)）$")


def parse_headline(item: dict) -> dict | None:
    """Google Newsの見出しから口コミの題・車種・年式を取り出す(投稿者名は捨てる)。"""
    t = item["title"]
    if m := _KAKAKU.match(t):
        title, model, year = m.groups()
        # 価格.comの「○年モデル」は世代の発売年なので、その年の12月時点の世代とみなす
        month, source = int(year) * 100 + 12, "価格.com"
    elif m := _GOO.match(t):
        model, title, y, mo = m.groups()
        month, source = (int(y) * 100 + int(mo) if y else None), "グーネット"
    elif m := _CARVIEW.match(t):
        title, model = m.groups()
        month, source = None, "carview!"
    else:
        return None
    gen, variant = classify(model, month, title)
    return {"title": title.strip()[:80], "url": item["url"], "source": source, "model": model.strip(),
            "gen": gen, "variant": variant, "rating": None, "mood": headline_sentiment(title),
            "date": time.strftime("%Y-%m-%d", time.gmtime(item["ts"] + 9 * 3600))}


_MODELS = ["クラウン", "クラウン（クロスオーバー）", "クラウン（スポーツ）", "クラウン（エステート）", "クラウン（セダン）",
           "クラウンアスリート", "クラウンロイヤル", "クラウンハイブリッド", "クラウンマジェスタ", "クラウンエステート",
           "クラウンセダン", "クラウンワゴン"]
_QUERIES = [q.format(m) for m in _MODELS for q in (
    "{} さんのレビュー site:carview.yahoo.co.jp",
    "{} さんのレビュー評価・評判 site:kakaku.com",
    "{} 口コミ・評価 site:goo-net.com",
)] + [
    "クラウン クロスオーバー 2022年モデル レビュー評価・評判 site:kakaku.com",
    "クラウン スポーツ 2023年モデル レビュー評価・評判 site:kakaku.com",
    "クラウン 2023年モデル セダン レビュー評価・評判 site:kakaku.com",
    "クラウンエステート 2025年モデル レビュー評価・評判 site:kakaku.com",
    "クラウンクロスオーバー 口コミ・評価 2023年 site:goo-net.com",
    "クラウンスポーツ 口コミ・評価 2024年 site:goo-net.com",
    "クラウン（クロスオーバー） さんのレビュー when:1y site:carview.yahoo.co.jp",
    "クラウン（スポーツ） さんのレビュー when:1y site:carview.yahoo.co.jp",
    "クラウン（セダン） さんのレビュー when:1y site:carview.yahoo.co.jp",
]


def fetch(previous: list[dict], last_run: int) -> tuple[list[dict], int, list[str]]:
    if previous and now_ts() - last_run < INTERVAL:
        return previous, last_run, []
    errors: list[str] = []
    fresh: list[dict] = []

    def news(q: str) -> list[dict]:
        try:
            return google_news(q, "jp")
        except Exception as exc:  # noqa: BLE001
            print(f"[warn] reviews:{q}: {exc}")
            errors.append(f"reviews:{q}")
            return []

    with ThreadPoolExecutor(4) as ex:
        for items in ex.map(news, _QUERIES):
            fresh += [r for i in items if (r := parse_headline(i))]
    for slug in _SLUGS:
        pages = list(_PAGES)
        for n, page in enumerate(pages):  # 最初のページで見つけた世代別ページをpagesに追加しながら巡回
            try:
                raw = http_get(f"{_BASE}/catalog/toyota/{slug}/review/{page}", retries=1).content.decode("utf-8", "replace")
            except Exception as exc:  # noqa: BLE001
                print(f"[warn] carsensor:{slug}/{page}: {exc}")
                errors.append(f"carsensor:{slug}")
                break
            time.sleep(0.8)
            fresh += parse_carsensor(raw)
            if n == 0:
                generations = sorted(set(re.findall(rf"/{slug}/review/(F\d+/)", raw)))
                pages += generations if len(generations) > 1 else ["page2/"] if "/review/page2/" in raw else []
    merged: dict[str, dict] = {}
    for r in previous + fresh:  # 新しい判定結果で上書き
        key = r["url"] if r["source"] == "カーセンサー" else r["source"] + normalize_title(r["model"] + r["title"])
        merged[key] = dict(r, date=min(r["date"], merged[key]["date"])) if key in merged else r
    out = sorted(merged.values(), key=lambda r: r["date"], reverse=True)[:MAX_REVIEWS]
    return out, (now_ts() if fresh else last_run), errors
