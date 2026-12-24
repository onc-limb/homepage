import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

/**
 * The base CSS of every page (`@layer base` in app/globals.css) reads only the
 * design system tokens (Issue #316).
 *
 * - body is painted with --ds-bg / --ds-fg / --ds-font, as the mock
 *   (docs/design-system/mock/Site.dc.html) draws the whole page.
 * - the headings get no weight, tracking or color from the base CSS.
 * - selection and scrollbar fall back to the browser defaults.
 * - color-scheme lives in the --ds-* theme blocks, so a nested
 *   data-theme="light" subtree (the /design samples) is light as well.
 */

const here = dirname(fileURLToPath(import.meta.url))
const globalsCss = readFileSync(join(here, "..", "..", "app", "globals.css"), "utf8")
const strippedCss = globalsCss.replace(/\/\*[\s\S]*?\*\//g, "")

type CssRule = { selectors: string[]; decls: Record<string, string> }

/** Innermost rule blocks with every declaration (custom properties included). */
function parseRules(css: string): CssRule[] {
    const rules: CssRule[] = []
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        // Drop at-statements such as `@tailwind base;` preceding the selector
        const selectors = (m[1].split(";").pop() ?? "")
            .split(",")
            .map((s) => s.trim().replace(/\s+/g, " "))
            .filter(Boolean)
        const decls: Record<string, string> = {}
        for (const d of m[2].matchAll(/([-\w]+)\s*:\s*([^;]+);/g)) {
            decls[d[1]] = d[2].trim().replace(/\s+/g, " ")
        }
        rules.push({ selectors, decls })
    }
    return rules
}

/** The body of the `@layer base { ... }` block (braces matched). */
function baseLayer(css: string): string {
    const open = css.search(/@layer base\s*\{/)
    if (open < 0) throw new Error("no @layer base block in app/globals.css")
    const start = css.indexOf("{", open) + 1
    let depth = 1
    for (let i = start; i < css.length; i++) {
        if (css[i] === "{") depth++
        if (css[i] === "}") depth--
        if (depth === 0) return css.slice(start, i)
    }
    throw new Error("unterminated @layer base block in app/globals.css")
}

const base = baseLayer(strippedCss)
const baseRules = parseRules(base)
const allRules = parseRules(strippedCss)

const sameSelectors = (rule: CssRule, selectors: string[]) =>
    rule.selectors.length === selectors.length && selectors.every((s) => rule.selectors.includes(s))

function baseRule(selectors: string[]): CssRule {
    const found = baseRules.filter((rule) => sameSelectors(rule, selectors))
    expect(found, `@layer base rule for ${selectors.join(", ")}`).toHaveLength(1)
    return found[0]
}

const HEADINGS = ["h1", "h2", "h3", "h4"]

describe("base CSS of every page (app/globals.css @layer base)", () => {
    it("finds the base rules (guards against a broken parser)", () => {
        expect(baseRules.length).toBeGreaterThanOrEqual(5)
    })

    describe("body", () => {
        it("paints the page with the ds ground, text color and font", () => {
            const { decls } = baseRule(["body"])
            expect(decls["background"]).toBe("var(--ds-bg)")
            expect(decls["color"]).toBe("var(--ds-fg)")
            expect(decls["font-family"]).toBe("var(--ds-font)")
        })

        it("drops the old letter-spacing and font-feature-settings", () => {
            const { decls } = baseRule(["body"])
            expect(decls).not.toHaveProperty("letter-spacing")
            expect(decls).not.toHaveProperty("font-feature-settings")
        })

        it("keeps the other body declarations", () => {
            const { decls } = baseRule(["body"])
            expect(decls).toMatchObject({
                "-webkit-font-smoothing": "antialiased",
                "-moz-osx-font-smoothing": "grayscale",
                "overflow-x": "hidden",
                "min-height": "100vh",
            })
        })

        it("sets the ground, text color and font of body in that rule only", () => {
            const offenders = allRules
                .filter((rule) => rule.selectors.includes("body") && !sameSelectors(rule, ["body"]))
                .flatMap((rule) =>
                    ["background", "background-color", "color", "font-family", "font"]
                        .filter((prop) => prop in rule.decls)
                        .map((prop) => `${rule.selectors.join(", ")}: ${prop}`),
                )
            expect(offenders).toEqual([])
        })
    })

    it("gives code, kbd, samp and pre the ds font (preflight would give them ui-monospace)", () => {
        const { decls } = baseRule(["code", "kbd", "samp", "pre"])
        expect(decls).toEqual({ "font-family": "var(--ds-font)" })
    })

    it("drops the frame of a button by its width only, so that the border utilities can draw one", () => {
        const { decls } = baseRule(["button"])
        expect(decls["border-width"]).toBe("0")
        expect(Object.keys(decls).filter((name) => /^border(-style)?$/.test(name))).toEqual([])
    })

    describe("headings", () => {
        it("gives h1-h4 only margin: 0", () => {
            const { decls } = baseRule(HEADINGS)
            expect(decls).toEqual({ margin: "0" })
        })

        it("has no other rule for h1-h4 in app/globals.css", () => {
            const others = allRules
                .filter((rule) => rule.selectors.some((s) => HEADINGS.includes(s)))
                .filter((rule) => !sameSelectors(rule, HEADINGS))
            expect(others.map((rule) => rule.selectors.join(", "))).toEqual([])
            expect(allRules.filter((rule) => sameSelectors(rule, HEADINGS))).toHaveLength(1)
        })
    })

    describe("selection and scrollbar", () => {
        it.each(["::selection", "::-webkit-scrollbar"])(
            "has no %s rule anywhere in app/globals.css",
            (pseudo) => {
                const offenders = allRules
                    .flatMap((rule) => rule.selectors)
                    .filter((selector) => selector.includes(pseudo))
                expect(offenders).toEqual([])
            },
        )
    })

    it("reads only --ds-* custom properties", () => {
        const read = [...base.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1])
        expect(read.length).toBeGreaterThan(0)
        expect(read.filter((name) => !name.startsWith("--ds-"))).toEqual([])
    })
})

describe("color-scheme (app/globals.css)", () => {
    const SCOPES = [
        ["dark", ":root"],
        ["dark", ':root[data-theme="dark"]'],
        ["dark", '[data-theme="dark"]'],
        ["light", ':root[data-theme="light"]'],
        ["light", '[data-theme="light"]'],
    ] as const

    it.each(SCOPES)("is %s for %s, in the --ds-* theme block", (scheme, selector) => {
        // Every rule matching the selector that sets color-scheme (later wins)
        const setting = allRules.filter(
            (rule) => rule.selectors.includes(selector) && "color-scheme" in rule.decls,
        )
        expect(setting.length, `color-scheme for ${selector}`).toBeGreaterThan(0)
        const last = setting[setting.length - 1]
        expect(last.decls["color-scheme"]).toBe(scheme)
        expect(last.decls, `${selector}: the rule also defines --ds-bg`).toHaveProperty("--ds-bg")
    })

    it("is set only in the two --ds-* theme blocks", () => {
        const setting = allRules.filter((rule) => "color-scheme" in rule.decls)
        expect(setting.map((rule) => rule.selectors)).toEqual([
            [":root", ':root[data-theme="dark"]', '[data-theme="dark"]'],
            [':root[data-theme="light"]', '[data-theme="light"]'],
        ])
        for (const rule of setting) {
            expect(rule.decls, rule.selectors.join(", ")).toHaveProperty("--ds-bg")
        }
    })
})
