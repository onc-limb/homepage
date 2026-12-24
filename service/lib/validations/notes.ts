import { z } from "zod"

/**
 * service/docs/notes/{thoughts,books}/*.md の frontmatter。
 * 共通の鍵は thought・book で同じ。author・isbn・officialUrl・readAt は book だけが持てる
 * （thought にとっては知らない鍵）。知らない鍵・型の違い・必須の欠けはすべて失敗にする。
 * 値の補完や型の変換はしない。
 */

// 一覧は updatedAt で並べるので、読めない日付は並びを黙って壊す。YAML のクォートしない日付（Date）は型の違いで失敗する
const noteDateTime = z.string().refine((value) => !Number.isNaN(Date.parse(value)), { message: "must be a date-time" })

// id はそのまま詳細ページの URL になる。日本語や空白は、一覧と sitemap に出ても詳細が 404 になるので、雛形の決まり（英数字とハイフン）に揃える
const noteId = z.string().regex(/^[A-Za-z0-9-]+$/, { message: "must contain only ASCII letters, digits and hyphens" })

const commonShape = {
    id: noteId,
    title: z.string(),
    topics: z.array(z.string()),
    createdAt: noteDateTime,
    updatedAt: noteDateTime,
    publish: z.boolean(),
}

export const thoughtFrontmatterSchema = z.strictObject({
    ...commonShape,
    kind: z.literal("thought"),
})

export const bookFrontmatterSchema = z.strictObject({
    ...commonShape,
    kind: z.literal("book"),
    author: z.string(),
    isbn: z.string().optional(),
    officialUrl: z.string().optional(),
    readAt: noteDateTime.optional(),
})

/** 置き場に依らない検証の入口（置き場との照合は lib/notes.ts が置き場ごとのスキーマで行う） */
export const noteFrontmatterSchema = z.discriminatedUnion("kind", [thoughtFrontmatterSchema, bookFrontmatterSchema])

export type ThoughtFrontmatter = z.infer<typeof thoughtFrontmatterSchema>
export type BookFrontmatter = z.infer<typeof bookFrontmatterSchema>
export type NoteFrontmatter = z.infer<typeof noteFrontmatterSchema>
