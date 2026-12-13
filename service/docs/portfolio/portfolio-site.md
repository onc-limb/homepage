---
id: portfolio-site
updatedAt: "2025-12-26T20:10:09+09:00"
title: ポートフォリオサイト
description: Next.js と Tailwind CSS で構築した個人ポートフォリオサイト
longDescription: フルスタックエンジニアとしての技術力をアピールするためのポートフォリオサイト。Next.js を OpenNext で Cloudflare Workers に載せ、問い合わせの保存には Turso（libSQL）を使っている。
technologies:
    - Next.js
    - React
    - TypeScript
    - Tailwind CSS
    - Cloudflare Workers
    - Turso
role: 設計・開発・運用
period: 2024年〜
highlights:
    - App Router を使った静的生成（generateStaticParams）の実装
    - OpenNext による Cloudflare Workers へのデプロイ
    - 問い合わせの Slack・メール通知
category: personal
links:
    github: https://github.com/onc-limb/homepage
---

## 概要

フリーランスエンジニアとしてのスキルや実績をアピールするためのポートフォリオサイト。プロフィール・スキル・ポートフォリオはリポジトリの Markdown から描き、問い合わせフォームの内容は Turso に保存して Slack とメールで知らせる。

以前は、毎日の技術ニュースを AI で要約する機能と、認証付きの管理画面（NextAuth）があったが、いまは撤去している。ブログは Zenn へ移した。

## 背景・課題

フルスタックエンジニアとして、フロントエンドからバックエンド、インフラまで一貫して対応できることを示すために、実際に動くプロダクトとしてポートフォリオサイトを構築。

## アーキテクチャ

Next.js の App Router を採用し、OpenNext で Cloudflare Workers に載せている。main へのマージで Cloudflare の Workers Builds がデプロイする。

### コンポーネント

#### Frontend

Next.js App Router による React アプリケーション

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS

#### Hosting

OpenNext による Cloudflare Workers での配信

- Cloudflare Workers
- Workers Builds

#### Data / Notification

問い合わせの保存と通知

- Turso（libSQL）と drizzle（問い合わせの保存と、Zenn へ移したブログ記事の転送先）
- Slack の Webhook
- Cloudflare のメール送信（send_email のバインディング）

## 技術的な工夫

### App Router による最適化

Next.js の App Router を採用し、Server Components を活用してバンドルサイズを最小化。必要な部分のみ Client Components として実装。

### OpenNext での Cloudflare Workers へのデプロイ

Next.js を OpenNext で Cloudflare Workers 向けにビルドし、wrangler.jsonc で設定。

## 課題と解決策

### Cloudflare Workers での Next.js App Router の動作

**課題**: Next.js App Router を Cloudflare で動かすこと

**解決策**: OpenNext（@opennextjs/cloudflare）を使い、Cloudflare Workers 向けにビルド。wrangler.jsonc での適切な設定。

## 成果・学び

- ミニマルなデザインで読みやすいポートフォリオサイトを構築
- Cloudflare Workers での配信と、main へのマージによる自動デプロイ

## 今後の展望

- より詳細なプロジェクト紹介ページの充実
