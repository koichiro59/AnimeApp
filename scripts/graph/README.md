# グラフエンジニアリング継続改善システム

サイトを「ノード=ページ / エッジ=クロール可能な内部リンク」の有向グラフとしてモデル化し、
ホームから辿り着けない**孤立ノード**を検出するMVPエンジン。

設計思想・全体像は [`docs/graph-engineering-improvement.md`](../../docs/graph-engineering-improvement.md) を参照。

## 実行

```bash
npm run graph                 # レポートを標準出力
npm run graph -- --json       # scripts/graph/out/snapshot-YYYY-MM-DD.json も出力
npm run graph -- --top 50     # 孤立ノード表示件数（既定20）
```

DB接続は `.env.local` の `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`（読み取りのみ）。

## 何を見るか

| 指標 | 意味 |
|------|------|
| `孤立アニメ` | 年別ハブに載らず（放送時期が年として解釈できない）クロール到達不能な公開アニメ |
| `孤立キャラ(rich)` | 情報量があるのにホームから辿り着けないキャラ。理由（anime_id null / 作品非公開 / 作品孤立）付き |
| `到達率` | インデックス対象キャラのうち到達可能な割合（index_rate の代理） |
| `平均クロール深度` | ホームからの最短クリック数の平均 |

## クロール可能な内部リンク規則（エッジ定義）

実際のページのサーバー描画 `<Link>` を再現している。JSページング（一覧ページ）はクロール経路に数えない。

- `/` → `/animes`, `/characters`, 人気上位12アニメ
- `/animes` → 全年別ハブ
- `year:YYYY` → その年の全アニメ + 他の年別ハブ
- `anime:ID` → そのアニメの全キャラ
- `char:ID` → 登場作品 + 同作品の兄弟キャラ最大12件

## 今後の拡張（設計書ロードマップ参照）

- GSC連携（表示回数×孤立の優先度スコア）
- スナップショットのDB保存（`graph_metrics_snapshots`）と前日diff
- 孤立ノード解消の内部リンク/SQLをPRドラフト自動作成
- GitHub Actions 日次cron化
