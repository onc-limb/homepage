# OpenNext のキャッシュの構成

事前に描いたページと OG 画像を、Workers の static assets から配る構成の記録。選んだ理由は [ADR-0002](../../docs/adr/0002-opennext-static-assets-cache.md)。この文書は、構成・確かめ方・限界・Next 16 のキャッシュ機能の対応状況・TTFB・将来 R2 などへ移る手順を書く。

- 取得日: 公式ドキュメントはすべて 2026-12-13 に取得した。
- 版: `@opennextjs/cloudflare` 1.20.17、`@opennextjs/aws` 4.1.16、`next` 16.4.5、`wrangler` 4.161.0（`service/pnpm-lock.yaml` で確認）。
- 計測は、ローカルの preview（`opennextjs-cloudflare build` → `populateCache local` → `wrangler dev`、`--remote` は付けない）で行った。**値はローカルのもので、本番の値ではない。**

## 1. 構成

| 設定 | 値 | 場所 |
|---|---|---|
| incremental cache | `staticAssetsIncrementalCache`（読むだけ） | `open-next.config.ts` |
| tag cache | なし | 同上 |
| queue | なし | 同上 |
| `enableCacheInterception` | 指定なし | 同上 |
| キャッシュの写し | `opennextjs-cloudflare build && opennextjs-cloudflare populateCache local` | `wrangler.jsonc` の `build.command` |
| static assets | `.open-next/assets`（binding は `ASSETS`） | `wrangler.jsonc` |
| Cloudflare のリソース | `send_email` と `ratelimits`（問い合わせの送信回数の制限）のみ。R2・D1・KV・Durable Objects は無い | `wrangler.jsonc` |

- ビルドで事前に描いたページ（`/`、`/3f/portfolios` など）と、作品ごとの OG 画像は、`populateCache local` が `.open-next/assets/cdn-cgi/_next_cache/` に写す。Worker は、キャッシュの値を `ASSETS` から読む。
- 書き込みはできない。キャッシュに書こうとすると、`Failed to set to read-only cache` のログが出る（3 節の記録）。
- 公式の static assets の例は `enableCacheInterception: true` を付けている（キャッシュに当たる経路の cold start を速くするための指定）。この構成では付けていない。付けるかどうかは、設定を変える別の課題に回す（PPR を使うなら付けられない。5 節）。

## 2. 確かめ方

preview で、次の順に流す（リポジトリの直下からでなく、`service/` の中で行う）。`wrangler dev` は `build.command` を流すので、ビルドと `populateCache local` も一緒に動く。

- `.env*` の無い場所で流す（TAKT の worktree か、`.env*`・`.dev.vars`・`local.db` を除いて写した場所）。`.env.local` があると、`opennextjs-cloudflare build` が中身を Worker に焼き込み、`wrangler dev` も読む。`--var` で渡した名前だけは上書きされるが、ほかの名前（`TURSO_AUTH_TOKEN` など）は `.env.local` の値で動き、問い合わせの Server Action が本番の DB に書きうる。
- 起動の前に `ls -a | grep -E '^\.env|^\.dev\.vars'` が空であることを見る。起動ログに「Using secrets defined in .env」が出たら止める。

```bash
# 一時的な DB（/blog/<slug> のリダイレクトを確かめるときだけ。service/local.db と .env.local は使わない）
turso dev --db-file <tmp>/probe.db --port 18787
TURSO_DATABASE_URL=http://127.0.0.1:18787 pnpm db:migrate

# preview（--remote は付けない）
pnpm exec wrangler dev --port 18788 --var TURSO_DATABASE_URL:http://127.0.0.1:18787

# 応答のヘッダと TTFB
curl -sS -D - -o /dev/null -w 'ttfb=%{time_starttransfer}\n' http://localhost:18788/
```

- `x-nextjs-cache: HIT` なら、事前に描いたキャッシュから返っている。`MISS` なら、リクエストのたびにルートを動かしている。
- キャッシュの動きのログは、`NEXT_PRIVATE_DEBUG_CACHE=1` で出る（公式）。
- `wrangler deploy`・`versions upload`・`populateCache remote`・リソースを作るコマンドは、確かめでは流さない。

## 3. 事前に描いたページが HIT で返ること

今の構成（`staticAssetsIncrementalCache` + `populateCache local`）で、ローカルの preview を叩いた記録（2026-12-13、ヘッダは抜粋）。

| URL | ステータス | `x-nextjs-cache` | `Cache-Control` |
|---|---|---|---|
| `/` | 200 | HIT | `s-maxage=31536000` |
| `/3f/portfolios` | 200 | HIT | `s-maxage=31536000` |
| `/3f/portfolios/climbinsight/opengraph-image` | 200（`image/png`） | HIT | `public, max-age=0, must-revalidate` |
| `/3f/portfolios/iron-legion/opengraph-image` | 200 | HIT | 同上 |
| `/blog/<slug>`（公開済みで canonicalUrl を持つ行） | 308、`Location` は canonicalUrl | （付かない。ルートを動かして DB を読む） | — |

dummy の構成（`defineCloudflareConfig({})` の写し。6 節で作り方を書く）で、同じ手順を流した記録。

| URL | ステータス | `x-nextjs-cache` |
|---|---|---|
| `/` | 200 | MISS |
| `/3f/portfolios` | 200 | MISS |
| `/3f/portfolios/climbinsight/opengraph-image` | **500** | （付かない） |
| `/3f/portfolios/iron-legion/opengraph-image` | **500** | （付かない） |

dummy の OG 画像の 500 は、ログに `Uncaught Error: no such file or directory, readAll '/bundle/assets/fonts/MPLUS1Code-Regular.ttf'` が出る。Worker が、ビルド時の PNG を使わずにルートを動かし、字体を読めないため。dummy では `populateCache local` が `Incremental cache does not need populating` と出て、何も写さなかった。

### 存在しない URL のエラーのログ

今の構成で、ビルドで描かれなかった動的なセグメントの URL を叩くと、書き込みに失敗するエラーのログが 1 行出る（応答は 404）。

```text
GET /3f/portfolios/nope                  -> 404
  [ERROR] StaticAssetsIncrementalCache: Failed to set to read-only cache key=/route-cache/APP_PAGE/<hash>/$/3f/portfolios/nope type=cache
GET /3f/portfolios/nope/opengraph-image  -> 404
  [ERROR] StaticAssetsIncrementalCache: Failed to set to read-only cache key=/route-cache/APP_ROUTE/<hash>/$/3f/portfolios/nope/opengraph-image type=cache
GET /no-such-page                        -> 404（ログなし）
GET /blog/nope                           -> 404（ログなし）
```

`<hash>` は伏せた。1 回の叩きにつき 1 行で、画面や応答は壊れない。

## 4. 再検証の振る舞い（限界）

検証用の仮ルート（`export const revalidate = 60` を付け、本文に `new Date().toISOString()` を描くページ）を一時的に置き、同じ preview で確かめた。仮ルートは確かめたあとに消してあり、リポジトリには残っていない。

ビルドの完了から 60 秒以内（1 回目）と、60 秒より後（2 回目・3 回目）の応答。

| 時刻（UTC） | リクエスト | ステータス | `x-nextjs-cache` | `Cache-Control` | 本文の生成時刻 |
|---|---|---|---|---|---|
| 13:45:41 | 1 回目 | 200 | HIT | `s-maxage=54, stale-while-revalidate=2592000` | 2026-12-13T13:45:34.791Z |
| 13:46:50 | 2 回目 | 200 | STALE | `s-maxage=2, stale-while-revalidate=2592000` | 2026-12-13T13:45:34.791Z |
| 13:46:50 | 3 回目（直後） | 200 | STALE | 同上 | 2026-12-13T13:45:34.791Z |

- 60 秒を過ぎると `STALE` になるが、生成時刻は変わらない。再生成されず、ビルド時の内容を返し続ける。
- 2 回目のとき、`wrangler dev` に次のエラーが出る。再検証の依頼を送る queue が無いため。

  ```text
  [ERROR] Failed to revalidate stale page /cache-probe FatalError: Dummy queue is not implemented
  ```

- 同じ手順を dummy の構成で流した場合、仮ルートは毎回 `MISS` で、生成時刻はリクエストごとに変わった（13:47:49 → 13:47:50）。つまり dummy ではキャッシュが無く、毎回描く。
- まとめると、今の構成の `revalidate` は「ビルド時の内容を返し、期限が過ぎても再生成しない」。サイトに ISR が無いので、問題にならない。ISR やタグの再検証を使うなら、7 節の構成へ移る。
- 1 回目の `HIT` は、ビルドの完了から 60 秒以内に取った。ビルドから 60 秒より後に最初のリクエストを送ると、1 回目から `STALE` になる（別の実行で確認した）。

## 5. Next 16 のキャッシュ機能の対応状況

「今の構成」は、static assets の incremental cache・tag cache なし・queue なし。出典はすべて取得日 2026-12-13。

| 機能 | OpenNext Cloudflare の対応状況 | 今の構成で使えるか | 出典・検証 |
|---|---|---|---|
| `"use cache"` | 対応。公式の対応機能の一覧に「Composable Caching (`'use cache'`)」がある | **使えない**。static assets の incremental cache は、composable cache を扱うと `Composable cache is not supported in static assets incremental cache` の例外を投げる。preview では未検証（ソースで確認した） | https://opennext.js.org/cloudflare 、`@opennextjs/cloudflare` 1.20.17 の `static-assets-incremental-cache.js`（`getAssetUrl`） |
| `cacheTag` | 公式の 4 ページ（`/cloudflare`、`/cloudflare/caching`、`/cloudflare/cli`、`/cloudflare/known-issues`）に記載なし。未確認 | 使えない（`"use cache"` と同じ経路に載るため。ただし preview では未検証） | https://opennext.js.org/cloudflare/caching |
| `revalidateTag` | 記載あり。tag cache（`d1NextTagCache` か `doShardedTagCache`）が要る。自動のキャッシュ消去は、`revalidateTag` / `revalidatePath` のときだけ動く | **使えない**。tag cache が無い。preview では未検証 | https://opennext.js.org/cloudflare/caching |
| `updateTag` | 公式の 4 ページに記載なし。未確認 | 使えない（tag cache が無いため。preview では未検証） | 同上 |
| `cacheComponents`（PPR） | 対応機能の一覧に「Partial Prerendering (PPR)」がある。`cacheComponents` の語は記載なし。`caching` ページに「cache interception does not work with PPR」とある | 使える見込みは未確認。このサイトの `next.config.mjs` に `cacheComponents`・`ppr` の指定は無く、preview では未検証 | https://opennext.js.org/cloudflare 、https://opennext.js.org/cloudflare/caching |

- 「未確認」と書いたものは、公式に記載が無いだけで、対応していないとは言っていない。H-2 で使うなら、7 節の構成に移したうえで、preview で動かして確かめる。
- 公式の `known-issues` に載っているのは、キャッシュ用の Durable Objects がビルドで警告を出すこと（無視してよい）だけで、上の 5 機能に関する既知の問題は載っていない。

### H-2 へ進むときに要る構成の変更

H-2（`"use cache"`・`cacheTag`・PPR）に進むなら、次が要る。

1. incremental cache を、static assets（読むだけ）から R2（書ける）へ替える。`"use cache"` は、static assets では例外になる。
2. `cacheTag` / `revalidateTag` / `updateTag` を使うなら、tag cache（D1 か Durable Objects）を足す。
3. 時間ベースの再検証（`revalidate`・`cacheLife`）を使うなら、queue（`doQueue`）を足す。
4. PPR を使うなら、`enableCacheInterception` を付けない（公式: cache interception は PPR で動かない）。
5. `wrangler.jsonc` の `build.command` を消し、デプロイを `opennextjs-cloudflare deploy` にそろえる。残すと、デプロイの中でビルドがやり直されて build id が変わり、R2 のキャッシュが当たらなくなる（7 節）。

手順は 7 節に書いた。

## 6. TTFB

ローカルの preview の値で、本番の値ではない。目的は、dummy の構成と今の構成の比較で、絶対値の比較ではない。

- 手順: `curl -sS -o /dev/null -w '%{time_starttransfer}'` で、URL ごとに連続 10 回叩く。1 回目は暖機として除き、残りの 9 回の中央値を出す。単位は秒。
- 環境: 同じマシン、同じ `wrangler dev`（`--remote` なし）。`/blog/<slug>` は、`turso dev` の一時的な DB（`localhost`）を読む。
- 今の構成: リポジトリのまま。
- dummy の構成: `service/` を、リポジトリの外の一時ディレクトリへ `rsync -a`（`.open-next`・`.next`・`node_modules` を除く）で写し、`pnpm install --frozen-lockfile` を流してから、写しの `open-next.config.ts` だけを `defineCloudflareConfig({})` に書き換えた。写しは作業のあとで消した。コミットしていない。

| URL | dummy の構成（中央値） | 今の構成（中央値） | 備考 |
|---|---|---|---|
| `/` | 0.0396 | 0.0060 | dummy は `MISS`（毎回描く） |
| `/3f/portfolios` | 0.0366 | 0.0039 | dummy は `MISS` |
| `/3f/portfolios/climbinsight/opengraph-image` | 0.0051 | 0.0036 | **dummy は 500 のエラー応答の時間**。画像は返っていない |
| `/blog/<slug>` の 308 | 0.0055 | 0.0052 | どちらもルートを動かして DB を読む。差は無い |

測った値（秒）。

```text
今の構成
/                                          first=0.008863 rest=[0.012749 0.006237 0.006113 0.006156 0.005502 0.005535 0.005042 0.005985 0.005218] median9=0.005985
/3f/portfolios                             first=0.004116 rest=[0.003932 0.003727 0.004311 0.003913 0.003972 0.003832 0.004002 0.003691 0.004359] median9=0.003932
/3f/portfolios/climbinsight/opengraph-image first=0.003902 rest=[0.003297 0.003971 0.003026 0.003351 0.003649 0.003544 0.005202 0.004588 0.003677] median9=0.003649
/blog/probe-article                        first=0.022450 rest=[0.005678 0.006543 0.006253 0.005091 0.004796 0.005160 0.004957 0.005151 0.005628] median9=0.005160

dummy の構成
/                                          first=0.046744 rest=[0.042200 0.039851 0.038210 0.050601 0.039771 0.037940 0.038316 0.039645 0.037244] median9=0.039645
/3f/portfolios                             first=0.037222 rest=[0.037098 0.038934 0.036551 0.036644 0.035467 0.036490 0.039787 0.035206 0.036272] median9=0.036551
/3f/portfolios/climbinsight/opengraph-image first=0.004673 rest=[0.005499 0.005095 0.004262 0.005540 0.004546 0.004665 0.006118 0.006557 0.004730] median9=0.005095
/blog/probe-article                        first=0.006013 rest=[0.005848 0.005404 0.005713 0.006202 0.005483 0.005208 0.005062 0.005335 0.008748] median9=0.005483
```

- 読み取り: `/` と `/3f/portfolios` は、毎回描く構成の約 0.037〜0.040 秒から、キャッシュから返す約 0.004〜0.006 秒になった（ローカルの値）。OG 画像は dummy では画像が返らない（500）ので、比較できない。
- 本番（Cloudflare のエッジ）の TTFB は、ネットワーク・コールドスタート・キャッシュの状態で変わる。この表から本番の値は言えない。
- `/blog/<slug>` の `probe-article` は、一時的な DB に入れた検証用の行（公開済みで canonicalUrl を持つ）で、実データではない。

## 7. 将来 R2 などへ移る手順

ISR・`revalidate`・タグの再検証・`"use cache"` が要るときの移り先。**この文書は手順を書くだけで、リソースは作っていない。** 出典は公式ドキュメント（取得日 2026-12-13）。

### 7.1 作るリソース

| 用途 | 種類 | 名前の例 | リージョン | 必須か |
|---|---|---|---|---|
| incremental cache | R2 バケット | `onc-limb-next-cache` | ロケーションヒント `apac`（`wrangler r2 bucket create --location apac`）。ヒントは「best effort」で、バケットを最初に作るときだけ効く | 必須 |
| tag cache（どちらか一方） | D1 データベース | `onc-limb-next-tag-cache` | D1 のロケーションの指定方法は、今回の取得では未確認。作る前に公式で確認する | `revalidateTag` / `revalidatePath` / `updateTag` を使うとき |
| 同上 | Durable Objects（`DOShardedTagCache`、SQLite） | 名前は binding のみ | Cloudflare が割り当てる | 負荷が高い、またはタグの再検証を多用するとき（公式の推奨） |
| queue | Durable Objects（`DOQueueHandler`、SQLite） | binding のみ | 同上 | 時間ベースの再検証（`revalidate`）を使うとき |
| 自分自身の呼び出し | service binding `WORKER_SELF_REFERENCE`（自分のサービス `onc-limb`） | — | — | R2・D1 の公式の例に含まれる |

- 公式は、時間ベースの再検証には queue が必要で、オンデマンドの再検証だけ、または再検証を使わないときは要らない、としている。
- 自動のキャッシュ消去（`purgeCache`）は、ゾーン（独自ドメイン）と `CACHE_PURGE_API_TOKEN`・`CACHE_PURGE_ZONE_ID` が要る。必須ではなく、`revalidateTag` / `revalidatePath` のときだけ動く。
- R2 のロケーションヒントの値は、`wnam`・`enam`・`weur`・`eeur`・`apac`・`oc`。

### 7.2 作成の手順（流す前に、公式を読み直す）

```bash
# R2 バケット（wrangler）
npx wrangler@latest r2 bucket create onc-limb-next-cache --location apac

# D1（tag cache に D1 を使うとき。ダッシュボードでも作れる）
npx wrangler@latest d1 create onc-limb-next-tag-cache
```

- D1 には、`revalidations` テーブルが要る。`@opennextjs/cloudflare` 1.20.17 のソースでは、`INSERT INTO revalidations (tag, revalidatedAt, stale, expire) VALUES (?, ?, ?, ?)` と `SELECT tag, revalidatedAt, stale, expire FROM revalidations WHERE tag IN (...)` で読み書きしている。テーブルの作り方（CREATE 文）は、公式の `caching` ページ（取得した本文には載っていない）で確認する。
- Durable Objects は、リソースを作るコマンドは無い。`wrangler.jsonc` の `durable_objects` と `migrations` を書いて、デプロイすると作られる。
- 上のコマンドは、**このゴールでは流していない**。

### 7.3 `wrangler.jsonc` の変更点

```jsonc
{
    "r2_buckets": [{ "binding": "NEXT_INC_CACHE_R2_BUCKET", "bucket_name": "onc-limb-next-cache" }],
    "services": [{ "binding": "WORKER_SELF_REFERENCE", "service": "onc-limb" }],

    // tag cache を D1 にするとき
    "d1_databases": [
        { "binding": "NEXT_TAG_CACHE_D1", "database_id": "<DATABASE_ID>", "database_name": "onc-limb-next-tag-cache" }
    ],

    // tag cache を Durable Objects にするとき / queue を使うとき
    "durable_objects": {
        "bindings": [
            { "name": "NEXT_CACHE_DO_QUEUE", "class_name": "DOQueueHandler" },
            { "name": "NEXT_TAG_CACHE_DO_SHARDED", "class_name": "DOShardedTagCache" }
        ]
    },
    "migrations": [{ "tag": "v1", "new_sqlite_classes": ["DOQueueHandler", "DOShardedTagCache"] }]
}
```

- 上は、公式の例を `onc-limb` に合わせた形。tag cache は D1 か Durable Objects の**どちらか一方**を選ぶ。使わない側の行は書かない。
- R2 へ移るときは、`build.command` を消す（`populateCache remote` にもしない）。
  - `wrangler deploy` は、`opennextjs-cloudflare deploy` から呼ばれたときも `build.command` を流す。`deploy` が `populateCache remote` で R2 に書いた後に、`build.command` の `opennextjs-cloudflare build` が `next build` をやり直し、build id が変わる。R2 の鍵は build id を含むので、上がった Worker は R2 の中身を読めず、OG 画像は字体を読めずに 500 に戻る（`@opennextjs/cloudflare` 1.20.17 の `deploy.js`・`r2-incremental-cache.js` と wrangler 4.161.0 の custom build を読んで確かめた。リモートへのデプロイでは試していない）。
  - `remote` にすると、`wrangler dev` のたびにリモートの R2 へ書く。
  - デプロイは `pnpm deploy`（`opennextjs-cloudflare build && opennextjs-cloudflare deploy`）で行う。Workers Builds は、ビルドのコマンドを `npx opennextjs-cloudflare build`、デプロイのコマンドを `npx opennextjs-cloudflare deploy` にする。`deploy` が `populateCache remote` を自分で流す。
  - ローカルの確かめは `pnpm preview`（`populateCache local` のあとに `wrangler dev`）で行う。
  - `service/lib/__tests__/open-next-config.test.ts` の `build.command` の固定も、合わせて直す。
  - デプロイのあと、`/3f/portfolios/<id>/opengraph-image` が 200・`x-nextjs-cache: HIT` で返ることを見る。

### 7.4 `open-next.config.ts` の変更点

```ts
import { defineCloudflareConfig } from "@opennextjs/cloudflare/config"
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache"
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache"
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue"

export default defineCloudflareConfig({
    incrementalCache: r2IncrementalCache,
    tagCache: d1NextTagCache, // Durable Objects にするなら doShardedTagCache({ baseShardSize: 12 })
    queue: doQueue, // 時間ベースの再検証を使うときだけ
})
```

- `staticAssetsIncrementalCache` の import と、`service/lib/__tests__/open-next-config.test.ts` の固定は、移すときに合わせて直す。
- 公式は、R2 の前に置く regional cache（`withRegionalCache`）も紹介している。必要になってから決める。

### 7.5 費用の見込み

公式の料金ページ（取得日 2026-12-13）の無料枠。このサイトの規模（個人サイト）で、無料枠に収まる見込みだが、実際のリクエスト数は未計測。

| リソース | 無料枠（Workers Free） | 見込み |
|---|---|---|
| R2（Standard） | 保存 10 GB-month、Class A（書き込みなど）100 万回、Class B（読み取りなど）1,000 万回、egress は無料 | 事前に描いたキャッシュは約 18 MB（`du` で確認）なので、保存は収まる。Class B の月 1,000 万回を超えるかは、アクセス数次第（未計測） |
| D1 | 読み取り 500 万行/日、書き込み 10 万行/日、保存 5 GB | タグの再検証が少なければ収まる。超えると、翌日 00:00 UTC まで失敗する |
| Durable Objects | リクエスト 10 万回/日、実行時間 13,000 GB-s/日。Free プランは SQLite を使うものだけ | キャッシュ用は SQLite なので使える。超えると操作が失敗しうる |
| Queues（`doQueue` は Cloudflare Queues ではなく Durable Objects） | — | `doQueue` は上の Durable Objects の枠に入る。Cloudflare Queues を使う場合は 1 日 1 万 operations |

- 公式の注意: R2 の無料枠は Standard のみで、Standard の保存単価は 2027-01-01 以降の新規契約から $0.015 → $0.0185/GB-month に上がる（出典: https://developers.cloudflare.com/r2/pricing/ ）。無料枠の範囲では課金されない。
- ワーカーのサイズは、Free プランで 3 MiB、Paid プランで 10 MiB（公式、https://opennext.js.org/cloudflare ）。キャッシュの構成とは別の制約。
- 出典: https://developers.cloudflare.com/r2/pricing/ 、https://developers.cloudflare.com/d1/platform/pricing/ 、https://developers.cloudflare.com/durable-objects/platform/pricing/ 、https://developers.cloudflare.com/queues/platform/pricing/ 、https://developers.cloudflare.com/r2/reference/data-location/

## 8. 出典の一覧（取得日 2026-12-13）

- https://opennext.js.org/cloudflare/caching
- https://opennext.js.org/cloudflare/cli
- https://opennext.js.org/cloudflare
- https://opennext.js.org/cloudflare/known-issues
- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/r2/reference/data-location/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/queues/platform/pricing/
- `@opennextjs/cloudflare` 1.20.17 のソース（`static-assets-incremental-cache.js`、`d1-next-tag-cache.js`）
