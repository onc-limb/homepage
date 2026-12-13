# DB の本を本棚の md に書き出す

DB（`books`・`tags`・`book_tags`）の本を、3F の本棚の md（`docs/notes/books/book-<DB の id>.md`）に書き出す。
DB は読むだけで、テーブルとデータは変えない。1 冊が 1 ファイルになる。

## 開発 DB（`local.db`）から書き出す

```bash
cd service
pnpm db:export-books
```

## 本番 DB から書き出す（本人が行う）

`.env.local` を明示して流す。スクリプトの追加はしない。

```bash
cd service
pnpm exec tsx --env-file=.env.local scripts/export-books-to-notes.ts
```

出力は 4 行。`接続先`（接続したときと最後のまとめで 2 回）、`書いた: N 件`、`飛ばした（既にある）: M 件`。接続先は認証情報を含まない。
書き出した md をコミットするかは本人が決める。

## 既にあるファイル

同じ名前のファイルがあれば上書きせずに飛ばし、飛ばした数を出す。やり直すときは、そのファイルを消してから流す。

## 列と md の対応

| DB | md |
|---|---|
| `id` | ファイル名 `book-<id>.md`、frontmatter の `id: book-<id>` |
| `title` / `author` | `title` / `author` |
| タグ名（`book_tags` → `tags`、名前の昇順） | `topics`（無ければ `[]`） |
| `created_at` / `updated_at`（UTC） | `createdAt` / `updatedAt`（`YYYY-MM-DDTHH:MM:SSZ`） |
| `isbn` / `official_url` | `isbn` / `officialUrl`（値があるときだけ） |
| （なし） | `kind: book`、`publish: false`。`readAt` は書かない |
| `memo` | 本文（無ければ空） |
| `publisher`・`published_year`・`ogp_image`・`is_read` | 本文の先頭の HTML コメント 1 つ（画面には出ない） |

HTML コメントは次の形で、値は JSON（`null` も残る。`<` と `>` は `\u003c`・`\u003e`）。

```
<!--
publisher: "出版社"
published_year: 2013
ogp_image: null
is_read: true
-->
```
