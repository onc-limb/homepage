import fs from "node:fs"
import path from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

/**
 * 最初に読む JavaScript に three を入れないための import の contract tests. Reference: order.md AC-13, Issue #416
 * 普通の import だけをたどる。import type と import() は、最初に読むコードに残らない。
 */

const ROOT = path.resolve(__dirname, "../../..")
const SCREENS = fs
    .readdirSync(path.join(ROOT, "app"), { recursive: true, encoding: "utf-8" })
    .filter((file) => /(^|\/)(page|layout|error|global-error|not-found)\.tsx$/.test(file))
    .map((file) => `app/${file}`)

const isTypeOnly = (node: ts.ImportDeclaration | ts.ExportDeclaration) => {
    if (ts.isExportDeclaration(node)) return node.isTypeOnly
    const bindings = node.importClause?.namedBindings
    const onlyTypes = bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((item) => item.isTypeOnly)
    return Boolean(node.importClause?.isTypeOnly || (onlyTypes && !node.importClause?.name))
}

/** The file of this project that `source` names, or the name itself for a package. */
function resolve(from: string, source: string): string {
    if (!/^(\.|@\/)/.test(source)) return source
    const base = source.startsWith("@/") ? source.slice(2) : path.join(path.dirname(from), source)
    const found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => base + end).find((file) => fs.statSync(path.join(ROOT, file), { throwIfNoEntry: false })?.isFile())
    if (!found) throw new Error(`${from} imports ${source}, which is not found`)
    return found
}

const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf-8")
const importsOf = (file: string): string[] =>
    ts
        .createSourceFile(file, read(file), ts.ScriptTarget.Latest)
        .statements.filter((node) => ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        .flatMap((node) => (node.moduleSpecifier && !isTypeOnly(node) ? [resolve(file, (node.moduleSpecifier as ts.StringLiteral).text)] : []))

function reachedFrom(files: readonly string[]): Set<string> {
    const reached = new Set(files)
    // A Set also visits what is added while it is walked
    for (const file of reached) if (/\.tsx?$/.test(file)) importsOf(file).forEach((next) => reached.add(next))
    return reached
}

describe("the JavaScript that is read first", () => {
    it.each(SCREENS)("has no three from %s", (screen) => {
        const three = [...reachedFrom([screen])].filter((file) => /^three(\/|$)|^components\/walk\/(scene|game)\.ts$/.test(file))
        expect(three).toEqual([])
    })

    it("has the walk on Home, without the modules that read the md files", () => {
        const reached = [...reachedFrom(["app/page.tsx"])]
        expect(reached).toContain("components/walk/WalkScreen.tsx")
        const client = reachedFrom(reached.filter((file) => /\.tsx?$/.test(file) && /^\s*["']use client["']/.test(read(file))))
        expect([...client].filter((file) => file.endsWith(".md") || file === "lib/building/entries.ts")).toEqual([])
    })
})
