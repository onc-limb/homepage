# GitHub Copilot Agent Instructions

homepage（onclimb 山荘）で作業するときの決まり。構成と開発の手順はリポジトリ直下の `README.md`、エージェント向けの決まりは `CLAUDE.md` と `AGENTS.md` を正とする。ここには要点だけを置く。

## 構成

- `service/` が Next.js 16（App Router）のアプリ本体。OpenNext で Cloudflare Workers に載せる
- 見た目は自前のデザインシステムで作る。仕様は `docs/design-system.md`、部品は `service/components/ds/`、色・文字・余白は `--ds-*` トークン（Tailwind では `ds-*`）
- 画面の幅の切り替えは `docs/adr/0001-responsive-breakpoints.md` の md / lg / xl に揃える
- サイトに載せる文章（スキル・ポートフォリオ・プロフィール）は `service/docs/` の Markdown
- DB は libSQL を drizzle で扱う（`service/lib/db/`）。本番は Turso、開発は `service/local.db`

## 守ること

- コマンドはリポジトリ直下から `--dir service` で流す。変更を終える前に `pnpm --dir service exec tsc --noEmit`・`pnpm --dir service test`・`pnpm --dir service lint` を通す
- 依存を変えたら `pnpm-lock.yaml` も一緒にコミットする。`pnpm.overrides` は脆弱な範囲だけを同じメジャー版の中で上げる形にする（範囲を絞らない上書きが、別のメジャー版を持ち込んで実行時に壊したことがある）
- 本番に触れる操作（`pnpm deploy`、`db:*:prod`、`.env.local` を読む `db:seed`）はしない
- `.env*` と `local.db` の中身をコードやログに書き写さない
- ブランチは `develop` から切り、PR も `develop` へ出す（`main` はリリース用）
- コミットは Conventional Commits。機能の変更とリファクタはコミットを分ける
- 新しい見た目は既存の ds の部品とトークンで作る。影・グラデーション・角丸・アイコン・スクロールのアニメーションは使わない（`docs/design-system.md`）
