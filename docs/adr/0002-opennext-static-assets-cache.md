# ADR-0002: OpenNext の incremental cache は、Workers の static assets から読むだけの構成にする

- ステータス: 採用
- 日付: 2026-12-13
- 決めた人: 運営者

## 結論

`service/open-next.config.ts` の incremental cache は `staticAssetsIncrementalCache`（読むだけ）にする。ビルドで事前に描いたページと OG 画像は、`service/wrangler.jsonc` の `build.command` の末尾にある `opennextjs-cloudflare populateCache local` が `.open-next/assets` へ写し、Workers の static assets から配る。

tag cache と queue は置かない。R2・D1・Durable Objects・KV など、Cloudflare のリソースは作らない。再検証（`revalidate`・タグ）と ISR は、この構成では効かない。効かせたくなったときの移り先と手順は `service/docs/opennext-cache.md` に書いてある。

## 状況

- OpenNext の incremental cache の既定は dummy（何も入れない）。この状態だと、ビルドで作った OG 画像の PNG が使われず、Worker がリクエストのたびにルートを動かす。作品ごとの OG 画像（PR #402、Issue #259）では、字体のファイルを Worker の中から読めずに、5 件とも 500 になった。ローカルの workerd で再現した。
  - 今回、dummy の構成の写しで確かめ直しても、`/3f/portfolios/climbinsight/opengraph-image` は 500 で、ログに `no such file or directory, readAll '/bundle/assets/fonts/MPLUS1Code-Regular.ttf'` が出た（記録は `service/docs/opennext-cache.md` の 3 節）。
- このサイトに ISR は無い。`export const dynamic`・`export const revalidate`・`unstable_cache`・`"use cache"` は `service/` のどこにも無い。DB を読むのは、旧 URL `/blog/<slug>` のリダイレクト（Route Handler）と、問い合わせ（Server Action）だけで、どちらもキャッシュに載せない。
- Issue #257（H-1）は、R2 の incremental cache と D1 か Durable Objects の tag cache を設定する前提で書かれていた。上の 2 点で、その前提が変わった。

## 検討した案

### A. dummy のまま（採用しない）

- 良い点: 設定が要らない。
- 弱い点: 事前に描いたページと OG 画像がキャッシュから返らず、OG 画像が 500 になる。`service/lib/__tests__/open-next-config.test.ts` が、この退行を防ぐために設定を固定している。

### B. static assets の incremental cache（採用）

- 内容: 読むだけのキャッシュ。ビルド時の値を static assets から返す。公式は「read-only」で、「Revalidation is not supported with this cache」としている。
- 良い点: Cloudflare のリソースが要らない。費用も、運用する対象も増えない。サイトに ISR が無いので、足りないものが無い。ローカルの preview でも、事前に描いたページ・OG 画像は `x-nextjs-cache: HIT` で返った。
- 弱い点: 再検証と ISR は効かない。デプロイの手順に `populateCache local` が要る。

### C. R2 の incremental cache + D1 か Durable Objects の tag cache（採用しない）

- 良い点: ISR・`revalidateTag`・`revalidatePath` が効く。公式は R2 を勧めている。
- 弱い点: R2 バケット、D1 か Durable Objects、時間ベースの再検証には queue（Durable Objects）が要る。ISR のページが無い今は、使う場面が無いまま、作るもの・運用するもの・費用の確認が増える。
- 要るときの移り先として、手順を `service/docs/opennext-cache.md` の 7 節に書いた。

### D. KV の incremental cache（採用しない）

- 弱い点: 公式が「We do not recommend using KV because it is eventually consistent」として勧めていない。リソースも増える。C に移るなら、R2 を選ぶ。

## 採用の理由

- 事前に描いたページと画像を返すという要求を、リソースを増やさずに満たせるのは B だけ。
- サイトに ISR が無いので、B で足りないものが今は無い。C と D は、使わない機能のためにリソースと運用を足すことになる。
- B から C へ移るのは、設定の差し替え・リソースの作成・デプロイの手順の変更（`build.command` を消し、`opennextjs-cloudflare deploy` にそろえる。`service/docs/opennext-cache.md` の 7 節）で足りる。今 B を選んでも、後で C へ移れなくなることは無い。

## 帰結

- 再検証と ISR は効かない。`revalidate` を付けたページは、ビルド時に作った内容を返し続け、再生成されない。60 秒の `revalidate` を付けた仮ルートで確かめた結果は、`service/docs/opennext-cache.md` の 4 節にある。ローカルの preview では、60 秒を過ぎると `x-nextjs-cache: STALE` で古い内容を返し続け、再生成の依頼は `Dummy queue is not implemented` で失敗した。
- `"use cache"` は、この構成では使えない。composable cache を読み書きすると、`Composable cache is not supported in static assets incremental cache` で例外になる（`@opennextjs/cloudflare` 1.20.17 のソースで確認）。ほかの機能の対応状況は `service/docs/opennext-cache.md` の 5 節にある。
- ビルドで描かれなかった動的なセグメントの URL（例: 存在しない作品の ID）を叩くと、書き込みに失敗するエラーのログが 1 行出る。応答は 404 のままで、画面は壊れない。ローカルの preview で実際に出た 1 行は、次のとおり（`<hash>` は伏せてある）。

  ```text
  StaticAssetsIncrementalCache: Failed to set to read-only cache key=/route-cache/APP_PAGE/<hash>/$/3f/portfolios/nope type=cache
  ```

- デプロイの手順に `populateCache local` が要る。`wrangler.jsonc` の `build.command` に入れてあるので、`wrangler dev`・`wrangler deploy` を通る経路（`opennextjs-cloudflare preview`・`deploy` の中から呼ぶものを含む）では自動で動く。そのため `pnpm preview` と `pnpm deploy` は、ビルドを 2 回流す。
- `open-next.config.ts` と `wrangler.jsonc` の該当箇所は、`service/lib/__tests__/open-next-config.test.ts` が固定している。

## 出典

OpenNext Cloudflare の公式ドキュメント。すべて取得日は 2026-12-13。

- https://opennext.js.org/cloudflare/caching（static assets の incremental cache は read-only、再検証は未対応。R2 を推奨し、KV は勧めない。tag cache・queue の選択肢）
- https://opennext.js.org/cloudflare/cli（`populateCache` の `local` と `remote`）
- https://opennext.js.org/cloudflare（対応している Next.js の機能の一覧）
- https://opennext.js.org/cloudflare/known-issues

そのほか、`@opennextjs/cloudflare` 1.20.17 のソース（`dist/api/overrides/incremental-cache/static-assets-incremental-cache.js`）と、ローカルの preview の記録（`service/docs/opennext-cache.md`）。
