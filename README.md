# homepage

onclimb の個人サイト「onclimb 山荘」（https://onc-limb.com）。経歴・技術・作ったものを、階ごとに置いた山荘として見せる。

- **アプリ:** Next.js 16（App Router）・React 19・TypeScript
- **見た目:** Tailwind CSS 3 と、自前のデザインシステム（`docs/design-system.md`、`--ds-*` トークン、`service/components/ds/`）
- **実行環境:** OpenNext で Cloudflare Workers に載せる。`main` へのマージで Workers Builds が本番にデプロイする
- **データ:** プロフィール・スキル・ポートフォリオは `service/docs/` の Markdown。DB は libSQL を drizzle で扱う。本番は Turso、開発は `service/local.db`。サイトが DB から読み書きするのは、問い合わせ（`contacts`）と、Zenn へ移したブログの記事の転送先（`articles` の `canonical_url`）だけ。studio を廃止した後も、本・記事・タグのテーブルとデータは残してある
- **テスト:** vitest と Testing Library

## 構成

| 場所 | 中身 |
|---|---|
| `service/` | Next.js アプリ本体。依存とスクリプトはすべてここ |
| `service/app/` | ページと Route Handler。`/b1` `/1f` `/2f` `/3f` `/rf` の階、`/blog/<slug>` の転送、sitemap・robots |
| `service/components/` | UI。`ds/` がデザインシステムの部品 |
| `service/lib/` | データの読み込み・検証・建物（階と部屋）の計算。`lib/db/` にスキーマ |
| `service/docs/` | サイトに載せる Markdown（スキル・ポートフォリオ・プロフィール）と運用の資料 |
| `service/drizzle/`・`service/scripts/` | マイグレーションと DB の運用スクリプト |
| `command/` | 補助の CLI（ニュースのクロール） |
| `docs/` | デザインシステムの仕様、ADR、デザインのモック、リニューアルの資料 |

## 開発

Node.js 26（`service/.node-version`）と pnpm 10 を使う。コマンドはリポジトリの直下から `--dir service` で流す。

```bash
pnpm --dir service install
pnpm --dir service db:migrate   # service/local.db を作る・最新にする
pnpm --dir service dev          # http://localhost:3000
```

変更を終える前に、次の 3 つを通す。

```bash
pnpm --dir service exec tsc --noEmit
pnpm --dir service test
pnpm --dir service lint
```

### Workers の上での確認

ビルドとテストが通っても、Workers の上でだけ壊れることがある（依存の上書きや OpenNext の更新のあと）。依存や Next・OpenNext・wrangler の設定を変えたら、`main` に出す前に Workers の上で動かして確かめる。

```bash
pnpm --dir service preview   # opennextjs-cloudflare build のあと、wrangler で動かす
```

DB をつなぐ場合は、`turso dev --db-file <DB のファイル> --port 8089` を立て、`TURSO_DATABASE_URL=http://127.0.0.1:8089` を環境変数と `wrangler dev --var` の両方に渡す。

## ブランチとデプロイ

- ブランチは `develop` から切り、PR も `develop` へ出す
- `main` はリリース用。`develop` から `main` へのマージが、そのまま本番のデプロイになる
- `pnpm deploy` と `db:*:prod` は本番に触れる。手元からは流さない

エージェント向けの決まりは `CLAUDE.md` と `AGENTS.md` にある。
