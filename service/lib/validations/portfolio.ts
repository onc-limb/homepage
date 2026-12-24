import { z } from "zod"

/**
 * service/docs/portfolio/*.md の frontmatter。
 * 知らない鍵（links の中を含む）・型の違い・必須の欠けはすべて失敗にする。
 * 値の補完や型の変換はしない。
 */

/** 詳細ページが出すリンク。ProjectLinks と対応する（変更時は両方を直すこと）。 */
export const portfolioLinksSchema = z.strictObject({
    github: z.string().optional(),
    demo: z.string().optional(),
    article: z.string().optional(),
})

export const portfolioFrontmatterSchema = z.strictObject({
    id: z.string(),
    // The list is sorted by updatedAt, so an unreadable date would silently break the order.
    updatedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), { message: "updatedAt must be a date-time" }),
    title: z.string(),
    description: z.string(),
    technologies: z.array(z.string()),
    role: z.string(),
    period: z.string(),
    highlights: z.array(z.string()),
    // 以下は画面に出さない、または省略できる鍵。書き間違いと区別するためスキーマに書いて許す
    longDescription: z.string().optional(),
    links: portfolioLinksSchema.optional(),
    image: z.string().optional(),
    category: z.string().optional(),
})

export type PortfolioFrontmatter = z.infer<typeof portfolioFrontmatterSchema>
