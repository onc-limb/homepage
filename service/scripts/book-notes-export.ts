import fs from "node:fs/promises"
import path from "node:path"
import matter from "gray-matter"
import type { Client } from "@libsql/client"
import { describeTarget } from "./db-target"

/** books テーブルの 1 行（列名は lib/db/schema.ts の books に対応） */
export type BookRow = {
    id: number
    title: string
    author: string
    publisher: string | null
    publishedYear: number | null
    isbn: string | null
    officialUrl: string | null
    ogpImage: string | null
    memo: string | null
    isRead: boolean
    createdAt: string
    updatedAt: string
}

// datetime('now') の既定値（UTC、時差の印なし）
const DB_DATETIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/
// 旧 studio の PUT /api/books/[id] が書いた new Date().toISOString() の形（UTC）
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/

/** DB の日時を UTC の ISO 8601 にする。datetime('now') の形は直し、旧 studio の ISO の形はそのまま。ほかの形は本の id を付けて例外にする */
function toUtcIso(value: string, bookId: number, column: string): string {
    if (ISO_UTC.test(value)) return value
    const match = DB_DATETIME.exec(value)
    if (!match) throw new Error(`book ${bookId}: ${column} is neither 'YYYY-MM-DD HH:MM:SS' nor ISO 8601 UTC: ${value}`)
    return `${match[1]}T${match[2]}Z`
}

/** 値を JSON で書く。コメントを途中で閉じる・開く文字列にならないよう < と > は \u 表記にする */
function commentValue(value: string | number | boolean | null): string {
    return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e")
}

/** DB の 1 行とそのタグ名から、本棚の md のファイル名と中身を作る（純粋関数） */
export function bookRowToNote(row: BookRow, tagNames: string[]): { fileName: string; content: string } {
    const id = `book-${row.id}`
    const data: Record<string, unknown> = {
        id,
        title: row.title,
        kind: "book",
        topics: tagNames,
        createdAt: toUtcIso(row.createdAt, row.id, "created_at"),
        updatedAt: toUtcIso(row.updatedAt, row.id, "updated_at"),
        publish: false,
        author: row.author,
    }
    if (row.isbn) data.isbn = row.isbn
    if (row.officialUrl) data.officialUrl = row.officialUrl

    const comment = [
        "<!--",
        `publisher: ${commentValue(row.publisher)}`,
        `published_year: ${commentValue(row.publishedYear)}`,
        `ogp_image: ${commentValue(row.ogpImage)}`,
        `is_read: ${commentValue(row.isRead)}`,
        "-->",
    ].join("\n")
    const body = row.memo ? `${comment}\n\n${row.memo}` : comment

    return { fileName: `${id}.md`, content: matter.stringify(body, data) }
}

/** books・tags・book_tags を読む（SELECT だけ）。本は id の昇順、タグ名は昇順 */
export async function readBooks(client: Client): Promise<{ row: BookRow; tagNames: string[] }[]> {
    const books = await client.execute(
        "SELECT id, title, author, publisher, published_year, isbn, official_url, ogp_image, memo, is_read, created_at, updated_at FROM books ORDER BY id",
    )
    const tagRows = await client.execute(
        "SELECT bt.book_id AS book_id, t.name AS name FROM book_tags bt JOIN tags t ON t.id = bt.tag_id ORDER BY t.name",
    )
    const tagsByBook = new Map<number, string[]>()
    for (const tag of tagRows.rows) {
        const bookId = Number(tag.book_id)
        tagsByBook.set(bookId, [...(tagsByBook.get(bookId) ?? []), String(tag.name)])
    }
    return books.rows.map((r) => {
        const id = Number(r.id)
        return {
            row: {
                id,
                title: String(r.title),
                author: String(r.author),
                publisher: r.publisher === null ? null : String(r.publisher),
                publishedYear: r.published_year === null ? null : Number(r.published_year),
                isbn: r.isbn === null ? null : String(r.isbn),
                officialUrl: r.official_url === null ? null : String(r.official_url),
                ogpImage: r.ogp_image === null ? null : String(r.ogp_image),
                memo: r.memo === null ? null : String(r.memo),
                isRead: Boolean(r.is_read),
                createdAt: String(r.created_at),
                updatedAt: String(r.updated_at),
            },
            tagNames: tagsByBook.get(id) ?? [],
        }
    })
}

/** DB の本を outDir に 1 冊 1 ファイルで書く。既にあるファイルは上書きせず飛ばす */
export async function exportBooks(options: {
    client: Client
    url: string
    outDir: string
    log: (line: string) => void
}): Promise<{ written: number; skipped: number }> {
    const { client, url, outDir, log } = options
    log(`接続先: ${describeTarget(url)}`)

    const notes = (await readBooks(client)).map(({ row, tagNames }) => bookRowToNote(row, tagNames))
    await fs.mkdir(outDir, { recursive: true })

    let written = 0
    let skipped = 0
    for (const note of notes) {
        try {
            // wx: 既にあれば EEXIST で失敗する（確認と書き込みの間に作られても上書きしない）
            await fs.writeFile(path.join(outDir, note.fileName), note.content, { flag: "wx" })
            written++
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
            log(`飛ばした: ${note.fileName}`)
            skipped++
        }
    }

    log(`書いた: ${written} 件`)
    log(`飛ばした（既にある）: ${skipped} 件`)
    return { written, skipped }
}
