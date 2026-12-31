# CROWN Watch

トヨタ クラウンの最新トピックスと歴代モデルのYouTube動画を自動収集する、非公式の静的ダッシュボード。APIキー不要。

- **最新トピックス**: トヨタ公式 / 販売店公式(日本・米国) / メディア。時系列順。Global・日本・海外で切替
- **イベント**: 販売店・公式のイベントとオフ会・ミーティング(Google News / toyota.jp / YouTube)。3時間に1回更新
- **YouTube**: 最新順・アクセス数順 × Global・日本・海外
- **口コミ**: ポジティブ・ネガティブ × 世代(初代〜16代目) × 現行タイプ(クロスオーバー・スポーツ・エステート・セダン)。1日1回更新
- **Spec**: 初代〜16代目をボデー形状別に並べた諸元比較表。`site/data/specs.json` を手作業で更新する静的データ(出典は画面下部に掲載)
- **グラフ**: Specの散布図。縦軸・横軸を選択し、PDF(グラフのみ)とExcel(軸情報・グラフ・元の数値)に出力

## ローカル実行

```sh
pip install -r scripts/requirements.txt
(cd scripts && python fetch_data.py)
python -m http.server -d site 8000
```

## 構成

- `scripts/sources/topics.py` 取得元・検索語・ノイズ除外。販売店の追加は `JP_DEALERS` / `US_DEALERS` へ
- `scripts/sources/events.py` イベントの検索語・判定・開催日の読み取り。SNS投稿は `MANUAL` に手作業で追加
- `scripts/sources/youtube.py` 動画検索語と日本/海外の判定
- `scripts/sources/reviews.py` 口コミの取得・評価判定・世代判定
- `site/graph.js` 散布図の描画とPDF・Excel出力(外部ライブラリなし)。寸法の「（2.0L）」等の但し書きは `pick` でエンジンに対応付け
- `.github/workflows/update-dashboard.yml` 30分おきの更新とGitHub Pages公開

## 既知の制約

- 販売店情報はGoogle Newsに収録された公式サイトのみ。全販売店の網羅ではない
- 台湾は各販売店の公式サイトが収録されていないため、TOYOTA TAIWANと和泰汽車(総代理店)の公式情報で代替
- Google News経由の日付は掲載日であり、固定ページでは実際の公開日と異なることがある
- YouTubeの投稿日は「3週間前」等の表示から逆算した概算。検索ページの構造変更で取得できなくなる可能性がある
- 日本/海外の判定は動画タイトル・チャンネル名の言語に基づく推定
- X・Facebook・みんカラは規約で自動取得が制限されているため、オフ会の投稿は巡回せず検索リンクを設置
- 口コミは各サイトの規約に合わせ、評価点・見出し・リンクのみ掲載(本文・投稿者名は保存しない)。みんカラは規約で自動取得が禁止、Edmunds等の米国サイトはアクセス拒否のため対象外
- 評価点のない口コミは見出しの言葉による推定。根拠語がなければ「判定なし」
- 見出しの和訳は収集時に非公式のGoogle翻訳エンドポイントで生成する機械翻訳。失敗分は次回以降に補完
