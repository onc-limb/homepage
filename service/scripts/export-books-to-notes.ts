import path from "node:path"
import { connect } from "./db-target"
import { exportBooks } from "./book-notes-export"

/**
 * DB の本（books・tags・book_tags）を docs/notes/books/book-<id>.md に書き出す。
 * DB は読むだけ。既にあるファイルは上書きしない。手順は docs/books-export.md。
 *
 *   ローカル: pnpm db:export-books
 */
async function run() {
    const { client, url } = connect()
    try {
        await exportBooks({ client, url, outDir: path.resolve("docs/notes/books"), log: console.log })
    } finally {
        client.close()
    }
}

run().catch((err) => {
    console.error("Export failed:", err)
    process.exit(1)
})
