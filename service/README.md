# service

onclimb 山荘（homepage）の Next.js アプリ本体。構成・開発の手順・デプロイは、リポジトリ直下の [README.md](../README.md) にまとめてある。

よく使うコマンド（リポジトリ直下から）:

```bash
pnpm --dir service dev                  # 開発サーバー
pnpm --dir service exec tsc --noEmit    # 型チェック
pnpm --dir service test                 # vitest
pnpm --dir service lint                 # eslint
pnpm --dir service preview              # Workers の上で動かして確かめる
```
