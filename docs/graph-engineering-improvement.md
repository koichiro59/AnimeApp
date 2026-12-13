# アニレフ（aniref.net）グラフエンジニアリング継続改善システム 設計書

> サイトを「属性付き有向グラフ」としてモデル化し、**日次バッチ**で問題ノードを検出 →
> 施策を生成 → 適用 → 再測定する **自己改善ループ** の設計書。
> 最優先ゴールは **PV 増加**（測定代理指標 = GSC オーガニッククリック数）。

- 作成日: 2026-12-13
- データソース: **GSC API（自動取得）** + **Supabase DB**
- 実行環境: **GitHub Actions（日次 cron / schedule）** — GitHub のクラウド上で動くため、ローカルPCの電源・接続に依存しない
- 施策適用: **PR ドラフト自動作成**（マージ承認はユーザー）
- 原則: Supabase 直書き禁止（SQL 生成 or PR ドラフト経由）／有料 API は事前許可

---

## 1. 目的とゴール設計

| 層 | 指標 | 役割 | 取得元 |
|----|------|------|--------|
| 事業ゴール | **PV（ページビュー）** | 最優先の成果 | （GA 未連携のため直接測定しない） |
| North Star（測定代理） | **GSC オーガニッククリック数** | PV の大半を占める検索流入を代理測定 | GSC API |
| レバー指標（打ち手が直接効く） | 孤立ノード数 / 平均クロール深度 / インデックス率 | North Star を動かす中間変数 | DB + GSC API |
| ガードレール | 薄コンテンツ比率 / noindex 比率 | 副作用の暴走防止 | DB |

**因果の鎖:**
`孤立ノード削減・深度短縮 → クロール/インデックス率↑ → 表示回数↑ → クリック↑ → PV↑`

このループは「レバー指標を今週動かす → 数週後に North Star が動く」を前提に、
**施策（即時測定可）とNorth Star（遅延測定）を分けて追跡**する。

---

## 2. グラフモデル

GSC + DB だけで、外部クローラ無しに内部リンクグラフを再構築する。
エッジは「Next.js のリンク規則」をグラフビルダー側で再現して導出する（ページHTMLを取りに行かない）。

- **ノード** = 公開ページ
  - `character` / `anime` / `year_hub`（/animes/year/[year]）/ `genre_tag` / `home`
- **エッジ（有向・内部リンク）** = コード上のリンク規則をデータから再現
  - home → year_hub, year_hub → anime, anime → character, character → anime(出演), tag → character など
- **ノード属性**
  - `is_indexed`（GSC カバレッジ）, `impressions`, `clicks`, `position`, `ctr`（GSC）
  - `in_degree`（被内部リンク数）, `out_degree`, `pagerank`, `click_depth`（home からの最短距離）
  - `content_score`（充実度：本文長・翻訳有無・画像有無など DB 由来）, `is_noindex`

```mermaid
flowchart TB
    gsc["🔎 GSC API<br/>clicks/impr/position/index状況"]
    db[("🐘 Supabase<br/>ページ・内部リンク規則・充実度")]

    subgraph loop["日次 改善ループ (GitHub Actions)"]
        build["① グラフ再構築<br/>ノード属性 + PageRank + 深度"]
        detect["② 問題検出<br/>孤立/深い/低PRをスコアリング"]
        plan["③ 施策生成<br/>内部リンク追加・ハブ生成・noindex見直し"]
        apply["④ 適用<br/>PRドラフト自動作成 / SQL生成"]
        measure["⑤ 再測定<br/>指標スナップショット記録・前日diff"]
    end

    gsc --> build
    db --> build
    build --> detect --> plan --> apply --> measure
    measure -.->|翌日へ| build
```

---

## 3. 起点となる動作（トリガー）

| トリガー | 内容 | 採否 |
|----------|------|------|
| **日次 cron（GitHub Actions schedule）** | 毎日決まった時刻にループ1イテレーションを自動起動。GitHub クラウド上で動くためローカルPCに非依存 | ◎ 主軸 |
| **手動 slash command / workflow_dispatch** | 任意タイミングで即実行（既存 `seo-loop` の発展形） | ◎ 補助 |
| デプロイ後フック | 構造変化の即時検知。将来拡張 | △ v2 |

**採用: 日次 cron（GitHub Actions）を主軸 + 手動実行を補助。**
GSC データ自体は数日遅延で更新されるため North Star の評価は実質数日〜数週単位になるが、
検出・施策生成・PRドラフト化のサイクルは日次で回し、改善の手数を最大化する。

---

## 4. 定量な判断基準（指標定義）

### North Star
- **organic_clicks** = GSC 期間クリック数合計（7日移動平均・前週同曜日比で評価）

### レバー指標（施策で直接動かせる＝毎日評価）
| 指標 | 定義 | 目標方向 |
|------|------|----------|
| `orphan_count` | in_degree = 0 の公開ノード数 | ↓ |
| `avg_click_depth` | home からの最短距離の平均。到達不能は∞扱い | ↓ |
| `unreachable_count` | home から到達不能なノード数 | ↓ |
| `index_rate` | indexed / 公開 total | ↑ |
| `pagerank_gini` | PageRank 集中度（偏り） | ↓（適度に分散） |

### ガードレール（超えたら施策をブロック/警告）
| 指標 | 定義 | 意図 |
|------|------|------|
| `thin_content_ratio` | content_score < 閾値 のページ比率 | noindex で隠しすぎ・薄ページ量産の防止 |
| `noindex_ratio` | noindex 付与ページ比率 | インデックス対象を削りすぎない |

---

## 5. 問題検出アルゴリズム

各ノードに **改善優先度スコア** を付け、上位 N 件をその週のターゲットにする。

```
priority(node) =
    w1 * (孤立/到達不能フラグ)            # まず「道が無い」を最優先
  + w2 * normalize(click_depth)          # 深いほど高スコア
  + w3 * normalize(impressions)          # 需要がある(表示される)のに弱いページを優先
  + w4 * (1 - normalize(pagerank))       # 内部リンク価値が届いていない
  - w5 * (thin_content_flag)             # 薄ページは内部リンク施策から除外寄り
```

> 「**表示回数はあるのに孤立/低PageRank**」なノードが、最も費用対効果の高い改善対象
> （＝需要があるのにサイト内で冷遇されているページ）。

---

## 6. 施策の種類と適用方式

検出結果に対し Claude が施策を生成。**適用はすべて PR ドラフト自動作成 or SQL 生成経由**（直書き禁止）。
日次バッチは変更を直接本番へ反映せず、**毎日 PR ドラフトを1本起こす**。マージ承認はユーザー。

| 施策 | 対象 | 出力 |
|------|------|------|
| 内部リンク追加 | 孤立・低PageRank ノード | 関連ページへの導線を増やす（ハブ/関連リンク）PR ドラフト |
| ハブページ生成/強化 | 到達不能クラスタ | 年別/ジャンル等の集約ページ（既存 year_hub の拡張）PR ドラフト |
| noindex 見直し | 薄コンテンツ | 充実 or noindex 判定の SQL |
| コンテンツ充実 | 表示多・順位低 | 翻訳/タグ拡充（DeepL/Claude API は**事前許可**） |

---

## 7. 効果測定と記録

- 毎イテレーション（日次）で全指標の **スナップショットを DB テーブルに保存**（例: `graph_metrics_snapshots`）
- 翌日、North Star とレバー指標の **前日 diff** を算出しループ冒頭でレポート（North Star は7日移動平均で評価）
- 施策ごとに「対象ノード群」を記録し、数週後にそのノード群のクリック/インデックス変化を追跡（施策の効果帰属）

---

## 8. 実装コンポーネント案

```
scripts/graph/
  buildGraph.ts      # DB+リンク規則からグラフ構築・PageRank・深度
  fetchGsc.ts        # GSC API 取得（clicks/impr/position/coverage）
  detect.ts          # 優先度スコアリング・ターゲット抽出
  snapshot.ts        # 指標スナップショットを DB へ記録
  report.ts          # 前日 diff レポート生成
  makePr.ts          # 検出結果から内部リンク変更＋PRドラフトを自動作成
.github/workflows/
  graph-improve.yml  # 日次 cron (schedule) + 手動 (workflow_dispatch)
.claude/skills/
  graph-improve/     # ループ1イテレーション（seo-loop の発展・手動実行用）
```

### GitHub Actions / Secrets
日次 cron は GitHub クラウド上で実行されるため **ローカルPCの電源・接続に依存しない**。

| Secret 名 | 用途 |
|-----------|------|
| `GSC_SERVICE_ACCOUNT_JSON` | GSC API 用サービスアカウント鍵 |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | DB 読み取り（既存 `.env` から流用） |
| `GITHUB_TOKEN`（組み込み） | PR ドラフト自動作成 |

---

## 9. 段階的ロードマップ

| フェーズ | 内容 | North Star の扱い |
|----------|------|------------------|
| **MVP** | グラフ構築 + 孤立/深度検出 + 手動実行 + 内部リンク PR ドラフト | index_rate を主目標 |
| v1 | GSC 連携 + 優先度スコア（需要×孤立）+ スナップショット記録 | organic_clicks |
| v2 | 日次 cron（GitHub Actions）自動化 + 効果帰属レポート | organic_clicks（7日移動平均） |
| v3 | デプロイ後フック + ガードレール自動ブロック | 同上 |

---

## 10. リスクと前提

- GSC データは数日遅延 → 効果判定は「施策適用から2〜4週後」で見る
- リンク規則をコードから正確に再現しないとグラフが実態とズレる（v2 で実クロール検証を検討）
- PV の直接計測には将来 GA 連携が必要（現状は GSC クリックで代理）
- 有料 API（DeepL/Claude）利用・DB 書き込みは既存ルール（事前許可・SQL 生成方式）を厳守
