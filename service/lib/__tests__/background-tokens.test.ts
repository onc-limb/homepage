import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

/**
 * Legacy body background token contract tests.
 *
 * The old-design base CSS in app/globals.css (`@layer base`) still paints the
 * body of every page with --bg and --fg. Those two tokens stay until the base
 * CSS moves to the --ds-* tokens, so this test keeps their values fixed and
 * the body text readable on the body background (WCAG AA, 4.5:1). The --ds-*
 * tokens are covered by ds-tokens.test.ts and ds-tailwind-utilities.test.ts.
 */

const here = dirname(fileURLToPath(import.meta.url))
const globalsCss = readFileSync(join(here, "../../app/globals.css"), "utf8")

/** globals.css からテーマブロックの CSS 変数を抜き出す。 */
function parseThemeVars(css: string, selectorRegex: RegExp): Record<string, string> {
    const block = css.match(selectorRegex)
    if (!block) throw new Error(`theme block not found for ${selectorRegex}`)
    const vars: Record<string, string> = {}
    const declRe = /(--[\w-]+)\s*:\s*([^;]+);/g
    let m: RegExpExecArray | null
    while ((m = declRe.exec(block[1])) !== null) {
        vars[m[1]] = m[2].trim()
    }
    return vars
}

const darkVars = parseThemeVars(
    globalsCss,
    /:root,\s*:root\[data-theme="dark"\]\s*\{([^}]*)\}/
)
// The light block also matches non-root elements (see globals.css), so the
// selector list is matched loosely up to the opening brace.
const lightVars = parseThemeVars(
    globalsCss,
    /:root\[data-theme="light"\][^{]*\{([^}]*)\}/
)

function hexToRgb(hex: string): [number, number, number] {
    const h = hex.replace("#", "").trim()
    const full =
        h.length === 3
            ? h
                  .split("")
                  .map((c) => c + c)
                  .join("")
            : h
    return [
        parseInt(full.slice(0, 2), 16),
        parseInt(full.slice(2, 4), 16),
        parseInt(full.slice(4, 6), 16),
    ]
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
    const lin = (c: number) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrastRatio(a: string, b: string): number {
    const la = relativeLuminance(hexToRgb(a))
    const lb = relativeLuminance(hexToRgb(b))
    const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
    return (hi + 0.05) / (lo + 0.05)
}

const isSolidHex = (v: string) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v)

describe("legacy body background tokens", () => {
    it.each([
        ["dark", darkVars],
        ["light", lightVars],
    ] as const)("defines --bg and --fg as opaque hex values for the %s theme", (_theme, vars) => {
        // Given a legacy theme block in globals.css
        // When the body background and text tokens are read
        // Then both are present and an opaque hex (no rgba/gradient)
        for (const token of ["--bg", "--fg"]) {
            expect(vars[token], `${token} missing`).toBeDefined()
            expect(isSolidHex(vars[token]), `${token}=${vars[token]}`).toBe(true)
        }
    })

    it("keeps the body background values unchanged", () => {
        // Given the base CSS paints the body with --bg
        // Then dark stays deep-navy and light stays near-white
        expect(darkVars["--bg"]).toBe("#0a1020")
        expect(lightVars["--bg"]).toBe("#f2f5fb")
    })

    it.each([
        ["dark", darkVars],
        ["light", lightVars],
    ] as const)("--fg clears 4.5:1 against --bg for the %s theme", (_theme, vars) => {
        // Given --fg is the body text color and --bg the body background
        // When they are paired
        // Then the contrast ratio meets WCAG 2.2 AA for normal text (>= 4.5:1)
        const ratio = contrastRatio(vars["--fg"], vars["--bg"])
        expect(ratio, `--fg (${vars["--fg"]}) vs --bg (${vars["--bg"]}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(
            4.5
        )
    })
})
