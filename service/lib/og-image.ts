import { readFile } from "node:fs/promises"
import { join } from "node:path"

/**
 * What the per-project Open Graph image is drawn with.
 *
 * ImageResponse reads neither CSS variables nor next/font, so the --ds-* values
 * it needs are held here. app/globals.css is the source: the dark theme for
 * colors, :root for the rest. lib/__tests__/og-image.test.ts keeps them equal.
 */
export const OG_IMAGE_TOKENS = {
    "--ds-bg": "#12241a",
    "--ds-fg": "#e9ecdd",
    "--ds-fg-muted": "#a6b59b",
    "--ds-accent": "#f5b95c",
    "--ds-leading": "1.7",
    "--ds-space-4": "24px",
    "--ds-space-5": "48px",
} as const

/**
 * Font sizes (px) of the image. The 1200x630 card needs sizes far above the largest --ds-text-* token
 * (--ds-text-xl is 1.75rem), so they are named here, in one place, instead of taken from a token.
 */
export const OG_IMAGE_FONT_SIZES = {
    title: 72,
    description: 36,
    site: 40,
} as const

/** The --ds-font typeface. The font file is kept in the repository, so nothing is fetched at build or run time. */
export const OG_IMAGE_FONT_FAMILY = "M PLUS 1 Code"

const FONT_FILE = "assets/fonts/MPLUS1Code-Regular.ttf"

export async function loadOgImageFonts() {
    const file = await readFile(join(process.cwd(), FONT_FILE))
    const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
    return [{ name: OG_IMAGE_FONT_FAMILY, data, weight: 400 as const, style: "normal" as const }]
}
