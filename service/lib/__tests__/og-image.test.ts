import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import { loadOgImageFonts, OG_IMAGE_FONT_FAMILY, OG_IMAGE_TOKENS } from "@/lib/og-image"

/**
 * OG image (the per-project image of /3f/portfolios/<id>) token and font contract tests.
 *
 * ImageResponse cannot read CSS variables, so lib/og-image keeps the --ds-*
 * values it draws with. Those values must stay equal to app/globals.css (the
 * dark theme for colors, :root for the rest), so the values are never left
 * written in two places unchecked. The font is a file of the repository read
 * at build time; nothing on the image path fetches anything from outside.
 */

const here = dirname(fileURLToPath(import.meta.url))
const SERVICE_ROOT = join(here, "..", "..")
const readService = (rel: string) => readFileSync(join(SERVICE_ROOT, rel), "utf8")

/** The design system typefaces (--ds-font and --ds-font-prose). */
const DS_TYPEFACES = ["M PLUS 1 Code", "M PLUS 1"]

/** The sources that draw the OG image: the route, the token / font module and the component. */
const IMAGE_SOURCES = [
    "app/3f/portfolios/[id]/opengraph-image.tsx",
    "lib/og-image.ts",
    "components/portfolio/PortfolioOgImage.tsx",
]

/** --ds-* custom properties declared by rule blocks whose selector list contains `selector` (later wins). */
function dsVarsFor(css: string, selector: string): Record<string, string> {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "")
    const blockRe = /([^{}]+)\{([^{}]*)\}/g
    const out: Record<string, string> = {}
    let m: RegExpExecArray | null
    while ((m = blockRe.exec(stripped)) !== null) {
        const selectors = (m[1].split(";").pop() ?? "")
            .split(",")
            .map((s) => s.trim().replace(/\s+/g, " "))
        if (!selectors.includes(selector)) continue
        const declRe = /(--ds-[\w-]+)\s*:\s*([^;]+);/g
        let d: RegExpExecArray | null
        while ((d = declRe.exec(m[2])) !== null) out[d[1]] = d[2].trim().replace(/\s+/g, " ")
    }
    return out
}

const globalsCss = readService("app/globals.css")
const DARK = dsVarsFor(globalsCss, '[data-theme="dark"]')
const ROOT = dsVarsFor(globalsCss, ":root")
const TOKENS = OG_IMAGE_TOKENS as Readonly<Record<string, string>>

describe("OG image tokens (lib/og-image)", () => {
    it("holds the dark background, text and accent colors", () => {
        expect(Object.keys(TOKENS)).toEqual(expect.arrayContaining(["--ds-bg", "--ds-fg", "--ds-accent"]))
    })

    it("holds --ds-* tokens only", () => {
        for (const name of Object.keys(TOKENS)) expect(name).toMatch(/^--ds-[\w-]+$/)
    })

    it.each(Object.entries(TOKENS))(
        "keeps %s equal to app/globals.css (dark theme for colors, :root otherwise)",
        (name, value) => {
            // The color blocks of globals.css hold colors only; the other tokens live in the plain :root block.
            const expected = DARK[name] ?? ROOT[name]
            expect(expected, `${name} in globals.css`).toBeDefined()
            expect(value.toLowerCase()).toBe(expected.toLowerCase())
        },
    )

    it("holds the spacing and leading tokens, checked against the :root block of globals.css", () => {
        const fromRoot = Object.keys(TOKENS).filter((name) => !(name in DARK))
        expect(fromRoot).toEqual(expect.arrayContaining(["--ds-space-4", "--ds-space-5", "--ds-leading"]))
        for (const name of fromRoot) expect(ROOT[name], `${name} in :root`).toBeDefined()
    })

    it("takes the dark values, not the light ones", () => {
        const light = dsVarsFor(globalsCss, '[data-theme="light"]')
        expect(light["--ds-bg"]).not.toBe(DARK["--ds-bg"])
        expect(TOKENS["--ds-bg"].toLowerCase()).toBe(DARK["--ds-bg"].toLowerCase())
    })
})

describe("OG image font (lib/og-image)", () => {
    it("draws with a design system typeface", () => {
        expect(DS_TYPEFACES).toContain(OG_IMAGE_FONT_FAMILY)
    })

    it("loads the font data of that typeface as ttf, otf or woff (not woff2)", async () => {
        const fonts = await loadOgImageFonts()
        expect(fonts.length).toBeGreaterThan(0)
        for (const font of fonts) {
            expect(font.name).toBe(OG_IMAGE_FONT_FAMILY)
            const bytes = Buffer.from(font.data as ArrayBuffer)
            expect(bytes.length).toBeGreaterThan(1024)
            const magic = bytes.subarray(0, 4)
            const isTtf = magic.equals(Buffer.from([0x00, 0x01, 0x00, 0x00])) || magic.toString("latin1") === "true"
            const isOtf = magic.toString("latin1") === "OTTO"
            const isWoff = magic.toString("latin1") === "wOFF"
            expect(isTtf || isOtf || isWoff, `font magic ${magic.toString("hex")}`).toBe(true)
        }
    })

    it("keeps the font file and its OFL license in the repository", () => {
        expect(existsSync(join(SERVICE_ROOT, "assets/fonts/MPLUS1Code-Regular.ttf"))).toBe(true)
        const license = readService("assets/fonts/OFL.txt")
        expect(license).toMatch(/SIL OPEN FONT LICENSE/i)
    })

    it.each(IMAGE_SOURCES)("%s fetches nothing from outside (no fetch, no font CDN)", (file) => {
        const source = readService(file)
        expect(source).not.toMatch(/\bfetch\(/)
        expect(source).not.toMatch(/fonts\.googleapis|fonts\.gstatic|gstatic\.com/)
    })
})
