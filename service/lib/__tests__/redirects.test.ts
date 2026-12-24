import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { findFloor, findGroup } from "@/lib/building/floors"
import { SOCIAL_LINKS } from "@/lib/constants"
import { PERMANENT_REDIRECTS } from "@/lib/redirects.mjs"
import nextConfig from "@/next.config.mjs"

/**
 * Redirect contract tests.
 *
 * Retired URLs are mapped to their new URLs in one module (lib/redirects.mjs),
 * and next.config.mjs only returns that table from redirects(). Each entry is
 * permanent (Next answers 308), and the destinations match the FLOORS values
 * (and, for /blog, the Zenn url in SOCIAL_LINKS).
 */

const SERVICE_ROOT = path.resolve(__dirname, "../..")

const byOldUrl = (source: string) => PERMANENT_REDIRECTS.filter((entry) => entry.source === source)

describe("PERMANENT_REDIRECTS", () => {
    it("sends /contact permanently to the contact page on 1F", () => {
        expect(byOldUrl("/contact")).toEqual([
            { source: "/contact", destination: findGroup("contact").url, permanent: true },
        ])
        expect(findGroup("contact").url).toBe("/1f/contact")
    })

    it("sends /social permanently to the rooftop", () => {
        expect(byOldUrl("/social")).toEqual([{ source: "/social", destination: findFloor("rf").url, permanent: true }])
        expect(findFloor("rf").url).toBe("/rf")
    })

    it("sends /profile permanently to the profile page on 1F", () => {
        expect(byOldUrl("/profile")).toEqual([
            { source: "/profile", destination: findGroup("profile").url, permanent: true },
        ])
        expect(findGroup("profile").url).toBe("/1f/profile")
    })

    it("sends /skills permanently to the skills page on 2F", () => {
        expect(byOldUrl("/skills")).toEqual([
            { source: "/skills", destination: findGroup("skills").url, permanent: true },
        ])
        expect(findGroup("skills").url).toBe("/2f/skills")
    })

    it("sends /portfolio permanently to the portfolios list on 3F", () => {
        expect(byOldUrl("/portfolio")).toEqual([
            { source: "/portfolio", destination: findGroup("portfolios").url, permanent: true },
        ])
        expect(findGroup("portfolios").url).toBe("/3f/portfolios")
    })

    it("sends /portfolio/:id permanently to the same id under /3f/portfolios", () => {
        expect(byOldUrl("/portfolio/:id")).toEqual([
            { source: "/portfolio/:id", destination: `${findGroup("portfolios").url}/:id`, permanent: true },
        ])
    })

    it("does not redirect the new portfolios URLs, so they cannot loop", () => {
        // Next matches a source like /portfolio/:id against one path segment after /portfolio.
        const matches = (source: string, pathname: string) =>
            new RegExp(`^${source.replace(/:[a-z]+/gi, "[^/]+")}$`).test(pathname)
        for (const pathname of ["/3f/portfolios", "/3f/portfolios/climbinsight"]) {
            const hits = PERMANENT_REDIRECTS.filter((entry) => matches(entry.source, pathname))
            expect(hits, pathname).toEqual([])
        }
        expect(matches("/portfolio/:id", "/portfolio/climbinsight")).toBe(true)
    })

    it("sends /blog permanently to the Zenn profile in SOCIAL_LINKS", () => {
        const zenn = SOCIAL_LINKS.find((link) => link.name === "Zenn")
        expect(zenn?.url).toBe("https://zenn.dev/onclimb")
        expect(byOldUrl("/blog")).toEqual([{ source: "/blog", destination: zenn?.url, permanent: true }])
    })

    it("does not send /blog/<slug> to Zenn, so the Route Handler answers it", () => {
        // Next matches a source like /blog against the whole path, one segment per :param.
        const matches = (source: string, pathname: string) =>
            new RegExp(`^${source.replace(/:[a-z]+/gi, "[^/]+")}$`).test(pathname)
        expect(PERMANENT_REDIRECTS.filter((entry) => matches(entry.source, "/blog/hello-world"))).toEqual([])
        expect(PERMANENT_REDIRECTS.filter((entry) => entry.source.startsWith("/blog/"))).toEqual([])
    })

    it("sends /books permanently to the bookshelf on 3F", () => {
        expect(byOldUrl("/books")).toEqual([
            { source: "/books", destination: findGroup("books").url, permanent: true },
        ])
        expect(findGroup("books").url).toBe("/3f/books")
    })

    it("redirects neither the paths under /books nor the new bookshelf URL", () => {
        const matches = (source: string, pathname: string) =>
            new RegExp(`^${source.replace(/:[a-z]+/gi, "[^/]+")}$`).test(pathname)
        for (const pathname of ["/books/1", "/3f/books"]) {
            expect(PERMANENT_REDIRECTS.filter((entry) => matches(entry.source, pathname)), pathname).toEqual([])
        }
        expect(PERMANENT_REDIRECTS.filter((entry) => entry.source.startsWith("/books/"))).toEqual([])
    })

    it("holds only these eight redirects, each permanent without a status code override", () => {
        expect(PERMANENT_REDIRECTS.map((entry) => entry.source)).toEqual([
            "/contact",
            "/social",
            "/profile",
            "/skills",
            "/portfolio",
            "/portfolio/:id",
            "/blog",
            "/books",
        ])
        for (const entry of PERMANENT_REDIRECTS) {
            expect(entry.permanent, entry.source).toBe(true)
            expect(entry, entry.source).not.toHaveProperty("statusCode")
        }
    })
})

describe("next.config.mjs redirects()", () => {
    it("returns the table from lib/redirects.mjs as is", async () => {
        expect(typeof nextConfig.redirects).toBe("function")
        expect(await nextConfig.redirects!()).toEqual(PERMANENT_REDIRECTS)
    })

    it("does not write the table in the config file itself", () => {
        const source = fs.readFileSync(path.join(SERVICE_ROOT, "next.config.mjs"), "utf-8")
        expect(source).toMatch(/from\s+["']\.\/lib\/redirects\.mjs["']/)
        expect(source).not.toMatch(/destination\s*:/)
    })

    it("no longer has the images settings nor the mermaid resolveAlias, and keeps the @libsql/client alias", () => {
        expect(nextConfig).not.toHaveProperty("images")
        const source = fs.readFileSync(path.join(SERVICE_ROOT, "next.config.mjs"), "utf-8")
        expect(source).not.toMatch(/mermaid/i)
        expect(source).not.toMatch(/\bimages\s*:/)
        expect(source).toMatch(/['"]@libsql\/client['"]\s*:\s*['"]\.\/loaders\/empty-module\.js['"]/)
    })
})

describe("retired pages", () => {
    it("no longer has the app/contact and app/social routes", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/contact")), "app/contact").toBe(false)
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/social")), "app/social").toBe(false)
    })

    it("no longer has the app/profile route", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/profile")), "app/profile").toBe(false)
    })

    it("no longer has the app/skills route", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/skills")), "app/skills").toBe(false)
    })

    it("no longer has the app/portfolio route", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/portfolio")), "app/portfolio").toBe(false)
    })

    it("keeps the portfolios list and detail pages under app/3f/portfolios", () => {
        for (const file of ["page.tsx", "[id]/page.tsx"]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, "app/3f/portfolios", file)), file).toBe(true)
        }
    })

    it("no longer has the portfolio components replaced by the ds parts", () => {
        for (const file of ["PortfolioListClient.tsx", "PortfolioSection.tsx", "ProjectCard.tsx", "Pager.tsx"]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, "components/portfolio", file)), file).toBe(false)
        }
    })

    it("keeps the skills page under app/2f/skills and the studies page under app/b1/studies", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/2f/skills/page.tsx")), "app/2f/skills/page.tsx").toBe(true)
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/b1/studies/page.tsx")), "app/b1/studies/page.tsx").toBe(true)
    })

    it("keeps the profile page under app/1f/profile and the histories page under app/2f/histories", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/1f/profile/page.tsx")), "app/1f/profile/page.tsx").toBe(true)
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/2f/histories/page.tsx")), "app/2f/histories/page.tsx").toBe(
            true,
        )
    })

    it("keeps the contact page, form and server action under app/1f/contact", () => {
        for (const file of ["page.tsx", "ContactForm.tsx", "actions.ts"]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, "app/1f/contact", file)), file).toBe(true)
        }
    })

    it("no longer has the app/books route", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/books")), "app/books").toBe(false)
    })

    it("no longer has the book components", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "components/books")), "components/books").toBe(false)
    })

    it("no longer has the studio book pages nor the /api/books and /api/tags routes", () => {
        for (const dir of ["app/studio/books", "app/api/books", "app/api/tags"]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, dir)), dir).toBe(false)
        }
    })

    it("no longer has the book data access, types, validation, mock data and OGP fetcher in lib", () => {
        for (const file of [
            "lib/books.ts",
            "lib/types/book.ts",
            "lib/validations/book.ts",
            "lib/mock/books.json",
            "lib/ogp.ts",
        ]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, file)), file).toBe(false)
        }
    })

    it("no longer has the studio, so /studio is not found, and keeps the db schema", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/studio")), "app/studio").toBe(false)
        // Nothing else answers /studio: no redirect, and no dynamic segment or route group at the app root.
        expect(PERMANENT_REDIRECTS.filter((entry) => entry.source.startsWith("/studio"))).toEqual([])
        const catchAll = fs
            .readdirSync(path.join(SERVICE_ROOT, "app"))
            .filter((entry) => entry.startsWith("[") || entry.startsWith("("))
        expect(catchAll).toEqual([])
        expect(fs.existsSync(path.join(SERVICE_ROOT, "lib/db/schema.ts")), "lib/db/schema.ts").toBe(true)
    })

    it("no longer has the NextAuth config nor its route handler", () => {
        for (const file of ["lib/auth.ts", "app/api/auth"]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, file)), file).toBe(false)
        }
    })

    it("no longer has the shadcn ui components", () => {
        expect(fs.existsSync(path.join(SERVICE_ROOT, "components/ui")), "components/ui").toBe(false)
    })

    it("no longer has the blog pages and components, and answers /blog/<slug> with a Route Handler", () => {
        for (const file of ["app/blog/page.tsx", "app/blog/[slug]/page.tsx", "components/blog"]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, file)), file).toBe(false)
        }
        expect(fs.existsSync(path.join(SERVICE_ROOT, "app/blog/[slug]/route.ts")), "app/blog/[slug]/route.ts").toBe(
            true,
        )
    })

    it("no longer has the studio articles pages, components and studio-only queries", () => {
        for (const file of ["app/studio/articles", "components/studio/articles", "lib/articles/queries.ts"]) {
            expect(fs.existsSync(path.join(SERVICE_ROOT, file)), file).toBe(false)
        }
    })

    it("has no import of the removed blog and studio articles modules nor a link to /studio/articles in app, components or lib", () => {
        const RETIRED_MODULE =
            /["'](?:@\/|(?:\.{1,2}\/)+)(?:[\w.-]+\/)*?(?:components\/blog|components\/studio\/articles|app\/studio\/articles|articles\/queries)(?:\/[\w.-]+)*["']/
        const RETIRED_ROUTE = /["'`]\/studio\/articles(?:[/?][^"'`]*)?["'`]/
        const sourceFiles = ["app", "components", "lib"].flatMap((dir) =>
            fs
                .readdirSync(path.join(SERVICE_ROOT, dir), { recursive: true, encoding: "utf-8" })
                .filter((file) => /\.(ts|tsx|mjs)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file))
                .map((file) => path.join(dir, file)),
        )
        expect(sourceFiles.length).toBeGreaterThan(0)

        const offending = sourceFiles.filter((file) => {
            const source = fs.readFileSync(path.join(SERVICE_ROOT, file), "utf-8")
            return RETIRED_MODULE.test(source) || RETIRED_ROUTE.test(source)
        })
        expect(offending).toEqual([])
    })

    it("has no import of the removed book modules nor a link to the removed book routes in app, components or lib", () => {
        const RETIRED_MODULE =
            /["'](?:@\/|(?:\.{1,2}\/)+)(?:[\w.-]+\/)*?(?:lib\/books|lib\/ogp|types\/book|validations\/book|components\/books(?:\/[\w.-]+)*|mock\/books\.json)["']/
        // The one line that redirects the retired /books is allowed, once and only in lib/redirects.mjs.
        const REDIRECTS_FILE = path.join("lib", "redirects.mjs")
        const BOOKS_REDIRECT = '    { source: "/books", destination: "/3f/books", permanent: true },\n'
        const RETIRED_ROUTE = /["'`]\/(?:books|studio\/books|api\/books|api\/tags)(?:[/?][^"'`]*)?["'`]/
        const sourceFiles = ["app", "components", "lib"].flatMap((dir) =>
            fs
                .readdirSync(path.join(SERVICE_ROOT, dir), { recursive: true, encoding: "utf-8" })
                .filter((file) => /\.(ts|tsx|mjs)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file))
                .map((file) => path.join(dir, file)),
        )
        expect(sourceFiles.length).toBeGreaterThan(0)

        const offending = sourceFiles.filter((file) => {
            const text = fs.readFileSync(path.join(SERVICE_ROOT, file), "utf-8")
            const source = file === REDIRECTS_FILE ? text.replace(BOOKS_REDIRECT, "") : text
            return RETIRED_MODULE.test(source) || RETIRED_ROUTE.test(source)
        })
        expect(offending).toEqual([])
    })

    it("has no import of the removed auth and ui modules nor a link to /studio or /api/auth in app, components or lib", () => {
        const RETIRED_MODULE =
            /["'](?:next-auth(?:\/[\w.-]+)*|(?:@\/|(?:\.{1,2}\/)+)(?:[\w.-]+\/)*?(?:lib\/auth|components\/ui(?:\/[\w.-]+)*))["']/
        const RETIRED_ROUTE = /["'`]\/(?:studio|api\/auth)(?:[/?][^"'`]*)?["'`]/
        const sourceFiles = ["app", "components", "lib"].flatMap((dir) =>
            fs
                .readdirSync(path.join(SERVICE_ROOT, dir), { recursive: true, encoding: "utf-8" })
                .filter((file) => /\.(ts|tsx|mjs)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file))
                .map((file) => path.join(dir, file)),
        )
        expect(sourceFiles.length).toBeGreaterThan(0)

        const offending = sourceFiles.filter((file) => {
            const source = fs.readFileSync(path.join(SERVICE_ROOT, file), "utf-8")
            return RETIRED_MODULE.test(source) || RETIRED_ROUTE.test(source)
        })
        expect(offending).toEqual([])
    })
})

describe("retired dependencies", () => {
    const RETIRED_DEPENDENCIES = [
        "next-auth",
        "mermaid",
        "react-hook-form",
        "@hookform/resolvers",
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-avatar",
        "@radix-ui/react-checkbox",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-label",
        "@radix-ui/react-navigation-menu",
        "@radix-ui/react-popover",
        "@radix-ui/react-select",
        "@radix-ui/react-separator",
        "@radix-ui/react-slot",
        "@radix-ui/react-tabs",
        "class-variance-authority",
        "cmdk",
        "lucide-react",
        "clsx",
        "tailwind-merge",
    ]

    it("no longer lists the auth, mermaid, form and ui dependencies nor the mermaid>katex override in package.json", () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(SERVICE_ROOT, "package.json"), "utf-8")) as {
            dependencies?: Record<string, string>
            devDependencies?: Record<string, string>
            pnpm?: { overrides?: Record<string, string> }
        }
        const listed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
        expect(listed.filter((name) => RETIRED_DEPENDENCIES.includes(name))).toEqual([])
        expect(Object.keys(pkg.pnpm?.overrides ?? {})).not.toContain("mermaid>katex")
        // The packages the remaining code still uses stay.
        for (const name of ["next", "react", "drizzle-orm", "zod"]) {
            expect(listed, name).toContain(name)
        }
    })

    it("no longer lists them nor the mermaid>katex override in pnpm-lock.yaml", () => {
        const lockfile = fs.readFileSync(path.join(SERVICE_ROOT, "pnpm-lock.yaml"), "utf-8")
        // The overrides and the direct dependencies of the app sit before the resolved packages.
        const head = lockfile.slice(0, lockfile.indexOf("\npackages:"))
        expect(head).toContain("importers:")
        expect(head).not.toMatch(/^\s*mermaid>katex:/m)
        const direct = RETIRED_DEPENDENCIES.filter((name) =>
            new RegExp(`^\\s+'?${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}'?:\\s*$`, "m").test(head),
        )
        expect(direct).toEqual([])
    })
})

describe("the router OpenNext runs the redirects with", () => {
    // @opennextjs/aws matches next.config redirects with path-to-regexp ^6 (parse() returns an array).
    // A bare `path-to-regexp` override once forced 8.x on it, and every redirect answered 500 at runtime
    // while the build and the tests above still passed.
    it("keeps the path-to-regexp override to the vulnerable 8.x range only", () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(SERVICE_ROOT, "package.json"), "utf-8"))
        const overrides = Object.keys(pkg.pnpm?.overrides ?? {})
        expect(overrides).not.toContain("path-to-regexp")
        expect(overrides).toContain("path-to-regexp@>=8.0.0 <8.4.0")
    })

    it("resolves path-to-regexp 6 for @opennextjs/aws in pnpm-lock.yaml", () => {
        const lockfile = fs.readFileSync(path.join(SERVICE_ROOT, "pnpm-lock.yaml"), "utf-8")
        const snapshots = lockfile.slice(lockfile.indexOf("\nsnapshots:"))
        const block = snapshots.match(/^ {2}'@opennextjs\/aws@[^\n]*\n((?: {4,}[^\n]*\n)+)/m)
        expect(block).not.toBeNull()
        expect(block![1]).toMatch(/^ {6}path-to-regexp: 6\.\d+\.\d+$/m)
    })
})
