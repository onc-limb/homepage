import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join, relative, sep } from "node:path"
import tailwindConfig from "../../tailwind.config"

/**
 * Removal of the old design (Issues #314 #315 #316).
 *
 * Every page is drawn with the design system parts and the --ds-* tokens, so
 * the old animation parts, the old fonts, the old tokens and classes, their
 * Tailwind mappings and the dependencies only they used are gone.
 *
 * The old-design base CSS (`@layer base` in app/globals.css) still paints the
 * body, the headings, the selection and the scrollbar of every page, so the
 * tokens it reads stay (KEPT_LEGACY_TOKENS). Removing them would change every
 * page; they are reported instead of removed.
 */

const here = dirname(fileURLToPath(import.meta.url))
// service/lib/__tests__ -> service
const serviceRoot = join(here, "..", "..")
const readService = (rel: string) => readFileSync(join(serviceRoot, rel), "utf8")
const toKey = (file: string) => relative(serviceRoot, file).split(sep).join("/")

/** The removed animation parts (#314). */
const ANIMATIONS_DIR = "components/animations"

/** Fonts the root layout no longer loads, and the variables next/font gave them (#315). */
const REMOVED_FONT_LOADERS = ["Geist", "Geist_Mono", "Noto_Sans_JP", "Space_Grotesk", "JetBrains_Mono"]
const REMOVED_FONT_VARS = [
    "--font-geist",
    "--font-geist-mono",
    "--font-noto-jp",
    "--font-space-grotesk",
    "--font-jetbrains-mono",
]
/** The design system fonts, the only ones the root layout loads. */
const DS_FONT_LOADERS = ["M_PLUS_1", "M_PLUS_1_Code"]

/** Old tokens the base CSS still reads, and the selectors of the blocks that define them. */
const KEPT_LEGACY_TOKENS = [
    "--font-sans",
    "--bg",
    "--fg",
    "--fg-strong",
    "--accent",
    "--accent-soft",
    "--hairline-strong",
]
const KEPT_LEGACY_THEME_TOKENS = KEPT_LEGACY_TOKENS.filter((name) => name !== "--font-sans")

/** Animation selectors and keyframes (#314). */
const ANIMATION_SELECTORS = [
    ".shape",
    ".pulse-dot",
    ".pulse-ring",
    ".scroll-hint",
    ".live-blink",
    ".ticker-track",
    ".ticker-wrap",
    ".arch-flow-step",
    "[data-reveal]",
    ".site-bg-canvas",
]

/** Old classes that are not ordinary words, looked for in every string of the page code (#316). */
const LEGACY_CLASSES = [
    "font-mono",
    "eyebrow",
    "container-design",
    "btn",
    "btn-primary",
    "btn-ghost",
    "card-surface",
    "hairline",
    "grid-bg",
    "site-nav__link",
    "site-header",
    "site-bg-canvas",
    "is-revealed",
    "pulse-dot",
    "pulse-ring",
    "scroll-hint",
    "live-blink",
    "ticker-track",
    "ticker-wrap",
    "arch-flow-step",
    "dimmer",
    "text-accent",
]
/** Old classes that are also ordinary words, looked for in className values only (#316). */
const LEGACY_WORD_CLASSES = ["page", "shape", "dim", "strong"]

/** Keys of the old Tailwind color map (`bg-bg`, `text-fg-muted`, `border-hairline` ...) (#316). */
const LEGACY_COLOR_KEYS = [
    "bg",
    "bg-elev",
    "bg-elev-2",
    "surface",
    "surface-strong",
    "surface-solid",
    "surface-solid-strong",
    "hairline",
    "hairline-strong",
    "hairline-solid",
    "hairline-solid-strong",
    "fg",
    "fg-strong",
    "fg-muted",
    "fg-dim",
    "accent",
    "accent-strong",
    "accent-soft",
    "accent-glow",
    "cyan",
    "indigo",
    "violet",
    "amber",
    "rose",
    "border",
    "input",
    "ring",
    "background",
    "foreground",
    "primary",
    "secondary",
    "destructive",
    "muted",
    "popover",
    "card",
]
const COLOR_UTILITY_PREFIXES = [
    "bg",
    "text",
    "border",
    "border-[trblxyse]",
    "ring",
    "ring-offset",
    "outline",
    "divide",
    "fill",
    "stroke",
    "shadow",
    "placeholder",
    "caret",
    "decoration",
    "accent",
    "from",
    "via",
    "to",
]
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
const LEGACY_COLOR_UTILITY = new RegExp(
    `^(?:${COLOR_UTILITY_PREFIXES.join("|")})-(?:${LEGACY_COLOR_KEYS.map(escapeRe).join("|")})(?:/\\d+)?$`,
)

/** Dependencies and the override only the old design and the removed parts used. */
const REMOVED_DEPENDENCIES = ["tailwindcss-animate", "@tailwindcss/typography", "motion"]
const REMOVED_OVERRIDE_PACKAGE = "dompurify"

// --- source walk (same shape as shared-breakpoints.test.ts) ---

const SKIP_DIRS = new Set(["node_modules", ".next", ".open-next"])
const isTestFile = (key: string) => /\.test\.[jt]sx?$/.test(key) || key.split("/").includes("__tests__")

function collectFiles(dir: string, extensions: readonly string[]): string[] {
    if (!existsSync(dir)) return []
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) continue
            out.push(...collectFiles(join(dir, entry.name), extensions))
            continue
        }
        if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
            out.push(join(dir, entry.name))
        }
    }
    return out
}

const thisFile = toKey(fileURLToPath(import.meta.url))

/** Every source and test file under app, components and lib (except this test). */
const allFiles = ["app", "components", "lib"]
    .flatMap((d) => collectFiles(join(serviceRoot, d), [".ts", ".tsx", ".js", ".jsx", ".css"]))
    .map(toKey)
    .filter((key) => key !== thisFile)

/** The page code: non-test .ts / .tsx under app and components. */
const pageFiles = ["app", "components"]
    .flatMap((d) => collectFiles(join(serviceRoot, d), [".ts", ".tsx"]))
    .map(toKey)
    .filter((key) => !isTestFile(key))

/** Class-like tokens of a string: whitespace-split, variants (`md:`, `hover:`) and `!` / `.` dropped. */
const classTokens = (value: string) =>
    value
        .split(/\s+/)
        .map((token) => token.split(":").pop() ?? "")
        .map((token) => token.replace(/^[!.]+/, ""))
        .filter(Boolean)

/** Contents of the string and template literals of a source file. */
const stringLiterals = (source: string) =>
    [...source.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "")

/** Values of className attributes: className="..." / className={"..."} / className={`...`}. */
const classNameValues = (source: string) =>
    [...source.matchAll(/className=(?:"([^"]*)"|\{\s*"([^"]*)"\s*\}|\{\s*`([^`]*)`\s*\})/g)].map(
        (m) => m[1] ?? m[2] ?? m[3] ?? "",
    )

// --- globals.css ---

const globalsCss = readService("app/globals.css")
const strippedCss = globalsCss.replace(/\/\*[\s\S]*?\*\//g, "")

type CssBlock = { selectors: string[]; vars: Record<string, string> }

/** Innermost rule blocks (selector list + custom properties), comments removed (as in ds-tokens.test.ts). */
function parseBlocks(css: string): CssBlock[] {
    const blocks: CssBlock[] = []
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selectors = (m[1].split(";").pop() ?? "")
            .split(",")
            .map((s) => s.trim().replace(/\s+/g, " "))
            .filter(Boolean)
        const vars: Record<string, string> = {}
        for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
            vars[d[1]] = d[2].trim().replace(/\s+/g, " ")
        }
        blocks.push({ selectors, vars })
    }
    return blocks
}

const cssBlocks = parseBlocks(strippedCss)

/** Custom properties declared in globals.css that are not --ds-*. */
const declaredLegacyTokens = [
    ...new Set(
        cssBlocks.flatMap((block) => Object.keys(block.vars)).filter((name) => !name.startsWith("--ds-")),
    ),
]

describe("#314 animation parts", () => {
    it("has removed components/animations", () => {
        expect(existsSync(join(serviceRoot, ANIMATIONS_DIR))).toBe(false)
    })

    it("leaves no reference to components/animations in app, components or lib (tests included)", () => {
        // Guards against an empty walk
        expect(allFiles.length).toBeGreaterThan(50)
        const offenders = allFiles.filter((key) => readService(key).includes(ANIMATIONS_DIR))
        expect(offenders).toEqual([])
    })

    it("has removed every keyframes rule from app/globals.css", () => {
        expect(strippedCss).not.toMatch(/@keyframes\b/)
    })

    it.each(ANIMATION_SELECTORS)("has removed the %s rule from app/globals.css", (selector) => {
        const selectors = cssBlocks.flatMap((block) => block.selectors)
        const offenders = selectors.filter((s) => s.includes(selector))
        expect(offenders).toEqual([])
    })

    it("keeps the base CSS and the reduced-motion block", () => {
        expect(strippedCss).toMatch(/@layer base\s*\{/)
        expect(strippedCss).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{/)
    })
})

describe("#315 fonts", () => {
    const layoutTsx = readService("app/layout.tsx")

    it("imports only the design system fonts from next/font/google", () => {
        const imports = [...layoutTsx.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']next\/font\/google["']/g)]
        expect(imports).toHaveLength(1)
        const names = imports[0][1]
            .split(",")
            .map((name) => name.trim())
            .filter(Boolean)
        expect(names.sort()).toEqual([...DS_FONT_LOADERS].sort())
    })

    it("calls only the design system font loaders", () => {
        const called = [...layoutTsx.matchAll(/\b([A-Z][A-Za-z0-9_]*)\(\s*\{/g)]
            .map((m) => m[1])
            .filter((name) => [...REMOVED_FONT_LOADERS, ...DS_FONT_LOADERS].includes(name))
        expect(called.sort()).toEqual([...DS_FONT_LOADERS].sort())
    })

    it("loads no font through another path", () => {
        for (const source of [layoutTsx, globalsCss]) {
            expect(source).not.toContain("next/font/local")
            expect(source).not.toContain("fonts.googleapis.com")
            expect(source).not.toMatch(/@font-face\b/)
        }
    })

    it.each(REMOVED_FONT_VARS)("no longer mentions the removed font variable %s", (name) => {
        const pattern = new RegExp(`${escapeRe(name)}(?![\\w-])`)
        expect(globalsCss).not.toMatch(pattern)
        expect(layoutTsx).not.toMatch(pattern)
    })
})

describe("#316 old tokens and classes", () => {
    it("defines only the old tokens the base CSS still reads", () => {
        expect(declaredLegacyTokens.sort()).toEqual([...KEPT_LEGACY_TOKENS].sort())
    })

    it("keeps each kept theme token for both themes", () => {
        const legacyThemeBlocks = cssBlocks.filter((block) => "--bg" in block.vars)
        expect(legacyThemeBlocks.map((block) => block.selectors)).toEqual([
            [":root", ':root[data-theme="dark"]'],
            [':root[data-theme="light"]', '[data-theme="light"]'],
        ])
        for (const block of legacyThemeBlocks) {
            expect(Object.keys(block.vars).sort(), block.selectors.join(", ")).toEqual(
                [...KEPT_LEGACY_THEME_TOKENS].sort(),
            )
        }
    })

    it("reads every kept old token somewhere in app/globals.css", () => {
        // A kept token that nothing reads any more must be removed, not kept
        const unread = KEPT_LEGACY_TOKENS.filter(
            (name) => !new RegExp(`var\\(${escapeRe(name)}(?![\\w-])`).test(strippedCss),
        )
        expect(unread).toEqual([])
    })

    it("has removed the old component and utility layers from app/globals.css", () => {
        expect(strippedCss).not.toMatch(/@layer components\b/)
        expect(strippedCss).not.toMatch(/@layer utilities\b/)
    })

    it("scans a non-trivial number of page files (guards against an empty walk)", () => {
        expect(pageFiles.length).toBeGreaterThan(50)
    })

    it("reads no old token with var() in the page code", () => {
        const offenders = pageFiles.flatMap((key) =>
            [...readService(key).matchAll(/var\(\s*(--[\w-]+)/g)]
                .map((m) => m[1])
                .filter((name) => !name.startsWith("--ds-"))
                .map((name) => `${key}: ${name}`),
        )
        expect(offenders).toEqual([])
    })

    it("uses no old class in the page code", () => {
        const offenders = pageFiles.flatMap((key) => {
            const source = readService(key)
            const inStrings = stringLiterals(source)
                .flatMap(classTokens)
                .filter((token) => LEGACY_CLASSES.includes(token) || LEGACY_COLOR_UTILITY.test(token))
            const inClassNames = classNameValues(source)
                .flatMap(classTokens)
                .filter((token) => LEGACY_WORD_CLASSES.includes(token))
            const revealAttribute = source.includes("data-reveal") ? ["data-reveal"] : []
            return [...inStrings, ...inClassNames, ...revealAttribute].map((token) => `${key}: ${token}`)
        })
        expect(offenders).toEqual([])
    })
})

describe("#316 Tailwind config", () => {
    const extend = tailwindConfig.theme?.extend ?? {}

    it("maps only the ds colors", () => {
        expect(Object.keys(extend.colors ?? {})).toEqual(["ds"])
    })

    it("has dropped the shadcn and old-token settings", () => {
        expect(tailwindConfig.theme?.container).toBeUndefined()
        expect("prefix" in tailwindConfig).toBe(false)
        for (const key of ["borderRadius", "boxShadow", "keyframes", "animation", "transitionDuration"]) {
            expect(extend, key).not.toHaveProperty(key)
        }
    })

    it("keeps only the lodge-outside plugin", () => {
        expect(tailwindConfig.plugins).toHaveLength(1)
    })
})

describe("dependencies only the old design used", () => {
    it("no longer lists them nor the dompurify override in package.json", () => {
        const pkg = JSON.parse(readService("package.json")) as {
            dependencies?: Record<string, string>
            devDependencies?: Record<string, string>
            pnpm?: { overrides?: Record<string, string> }
        }
        const listed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
        expect(listed.filter((name) => REMOVED_DEPENDENCIES.includes(name))).toEqual([])
        expect(
            Object.keys(pkg.pnpm?.overrides ?? {}).filter((key) => key.startsWith(`${REMOVED_OVERRIDE_PACKAGE}@`)),
        ).toEqual([])
        // The packages the remaining code still uses stay.
        for (const name of ["next", "react", "tailwindcss"]) {
            expect(listed, name).toContain(name)
        }
    })

    it("no longer lists them nor the dompurify override in pnpm-lock.yaml", () => {
        const lockfile = readService("pnpm-lock.yaml")
        // The overrides and the direct dependencies of the app sit before the resolved packages.
        const head = lockfile.slice(0, lockfile.indexOf("\npackages:"))
        expect(head).toContain("importers:")
        expect(head).not.toMatch(new RegExp(`^\\s*'?${REMOVED_OVERRIDE_PACKAGE}@`, "m"))
        const direct = REMOVED_DEPENDENCIES.filter((name) =>
            new RegExp(`^\\s+'?${escapeRe(name)}'?:\\s*$`, "m").test(head),
        )
        expect(direct).toEqual([])
    })

    it("has removed components.json (the shadcn config)", () => {
        expect(existsSync(join(serviceRoot, "components.json"))).toBe(false)
    })
})
