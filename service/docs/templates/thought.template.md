---
# ノート（thought）の雛形。service/docs/notes/thoughts/<id>.md に置く
# 知らない鍵は失敗になる。author・isbn・officialUrl・readAt は本（book）だけの鍵
# 本文の生の HTML（タグとコメント）は画面に出ない。< を含む語（例: List<String>）は ` で囲む
id: note-id                          # ファイル名（.md を除く）と同じにする（英数字とハイフン）
title: ノートのタイトル
kind: thought                        # 置き場 thoughts/ と合わせる
topics:                              # 話題（文字列の配列。無ければ []）
  - 設計
createdAt: "2026-01-01T00:00:00+09:00"   # 日時はクォートする（クォートしない日付は失敗）
updatedAt: "2026-01-01T00:00:00+09:00"   # 一覧は新しい順に並ぶ
publish: false                       # true のものだけが公開される
---

## 内容

[考えたこと、気づいたことを自由に記入]
