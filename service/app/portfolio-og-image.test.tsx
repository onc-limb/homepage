import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { getProjects, listProjects } from "@/lib/portfolio"

import * as pageModule from "@/app/3f/portfolios/[id]/page"
import * as imageModule from "@/app/3f/portfolios/[id]/opengraph-image"

/**
 * /3f/portfolios/[id]/opengraph-image contract tests.
 *
 * The route makes one 1200x630 PNG per project at build time: it generates the
 * same ids as the detail page (generateStaticParams), reads no request-time
 * API, and is not found (404) for an id that is not a project.
 */

type Params = { params: Promise<{ id: string }> }

const SERVICE_ROOT = path.resolve(__dirname, "..")
const ROUTE_FILE = path.join(SERVICE_ROOT, "app/3f/portfolios/[id]/opengraph-image.tsx")

const image = imageModule as unknown as {
    default: (props: Params) => Response | Promise<Response>
    generateStaticParams?: () => Array<{ id: string }> | Promise<Array<{ id: string }>>
    size?: { width: number; height: number }
    contentType?: string
    dynamic?: string
    revalidate?: number | false
}
const page = pageModule as unknown as {
    generateStaticParams: () => Array<{ id: string }> | Promise<Array<{ id: string }>>
}

const params = (id: string): Params => ({ params: Promise.resolve({ id }) })

/** The list order of the real md (the same as the detail page's static params). */
const LIST_ORDER = ["climbinsight", "iron-legion", "noboru-note", "onclimb-industries", "portfolio-site"]

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404"
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

async function thrownBy(id: string): Promise<{ digest?: unknown }> {
    try {
        await image.default(params(id))
    } catch (error) {
        return error as { digest?: unknown }
    }
    throw new Error(`/3f/portfolios/${id}/opengraph-image returned an image instead of throwing`)
}

/** Width and height from the IHDR chunk of a PNG. */
function pngSize(bytes: Buffer): { width: number; height: number } {
    expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE), "PNG signature").toBe(true)
    expect(bytes.subarray(12, 16).toString("latin1"), "IHDR chunk").toBe("IHDR")
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

describe("portfolio OG image route exports", () => {
    it("declares a 1200x630 PNG", () => {
        expect(image.size).toEqual({ width: 1200, height: 630 })
        expect(image.contentType).toBe("image/png")
    })

    it("generates one image per project, the same ids as the detail page", async () => {
        expect(image.generateStaticParams, "generateStaticParams").toBeTypeOf("function")
        const generated = (await image.generateStaticParams!()).map(({ id }) => id)
        expect(generated).toEqual((await page.generateStaticParams()).map(({ id }) => id))
        expect(generated).toEqual(listProjects(getProjects()).map((project) => project.id))
        expect(generated).toEqual(LIST_ORDER)
    })

    it("is not made per request: no force-dynamic, no revalidate, no request-time API", () => {
        expect(image.dynamic).not.toBe("force-dynamic")
        expect(image.revalidate === undefined || image.revalidate === false).toBe(true)
        const source = fs.readFileSync(ROUTE_FILE, "utf-8")
        expect(source).not.toMatch(/\b(cookies|headers|draftMode|connection)\(/)
        expect(source).not.toMatch(/\bsearchParams\b/)
    })

    it("resolves the project and calls notFound in the route, taking the URL from lib/portfolio", () => {
        const source = fs.readFileSync(ROUTE_FILE, "utf-8")
        expect(source).toMatch(/\bresolveProjectPage\(/)
        expect(source).toMatch(/\bnotFound\(\)/)
        expect(source).not.toMatch(/["'`]\/3f\/portfolios/)
    })
})

describe("portfolio OG image rendering", () => {
    it("draws a 1200x630 PNG for a project with a Japanese title", async () => {
        const response = await image.default(params("noboru-note"))
        expect(response.headers.get("content-type")).toBe("image/png")
        const bytes = Buffer.from(await response.arrayBuffer())
        expect(pngSize(bytes)).toEqual({ width: 1200, height: 630 })
    }, 60_000)

    it.each([
        { id: "unknown", why: "unknown" },
        { id: "ClimbInsight", why: "the title instead of the id" },
        { id: "portfolio-site.md", why: "the md file name with its extension" },
    ])("is not found for $id ($why)", async ({ id }) => {
        expect((await thrownBy(id)).digest).toBe(NOT_FOUND_DIGEST)
    })
})
