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

出力は `接続先`（接続したときと最後のまとめで 2 回）、飛ばしたファイルごとの `飛ばした: <名前>`、`書いた: N 件`、`飛ばした（既にある）: M 件`。接続先は認証情報を含まない。
書き出した md をコミットするかは本人が決める。リポジトリは公開なので、`publish: false` でもコミットした md は GitHub で読める。メモを公開しない本は、コミットする前にメモを消すか、置き場から外す。

開発 DB で試した後に本番から書き出すときは、先に `docs/notes/books/book-*.md` を消してから流し、`飛ばした（既にある）: 0 件` であることを見る（id はどちらも 1 から振られるので、消さないと開発の中身が残る）。

## 既にあるファイル

同じ名前のファイルがあれば上書きせずに飛ばし、飛ばした名前と数を出す。やり直すときは、そのファイルを消してから流す。

## 列と md の対応

| DB | md |
|---|---|
| `id` | ファイル名 `book-<id>.md`、frontmatter の `id: book-<id>` |
| `title` / `author` | `title` / `author` |
| タグ名（`book_tags` → `tags`、名前の昇順） | `topics`（無ければ `[]`） |
| `created_at` / `updated_at`（UTC） | `createdAt` / `updatedAt`。`YYYY-MM-DD HH:MM:SS` は `YYYY-MM-DDTHH:MM:SSZ` に直す。旧 studio が書いた `...Z` の値はそのまま |
| `isbn` / `official_url` | `isbn` / `officialUrl`（値があるときだけ） |
| （なし） | `kind: book`、`publish: false`。`readAt` は書かない |
| `memo` | 本文（無ければ空） |
| `publisher`・`published_year`・`ogp_image`・`is_read` | 本文の先頭の HTML コメント 1 つ（今の `Prose` は生の HTML を文字として出すので、本の本文を画面に出す前に `Prose` で落とす必要がある） |

HTML コメントは次の形で、値は JSON（`null` も残る。`<` と `>` は `\u003c`・`\u003e`）。

```
<!--
publisher: "出版社"
published_year: 2013
ogp_image: null
is_read: true
-->
```
