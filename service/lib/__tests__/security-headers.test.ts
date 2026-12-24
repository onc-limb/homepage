import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"

import nextConfig from "@/next.config.mjs"

/**
 * Security header contract tests.
 *
 * The expected values are written here on purpose, not imported from the table,
 * so that a wrong value in the table fails. The headers are read through
 * next.config.mjs, so that a missing headers() fails as well.
 */

const headersFor = async (pathname: string) => {
    const response = await unstable_getResponseFromNextConfig({ url: `https://example.com${pathname}`, nextConfig })
    // The helper builds a text response, so content-type comes from its body and not from the config.
    return Object.fromEntries([...response.headers].filter(([key]) => key !== "content-type"))
}

describe("next.config.mjs headers()", () => {
    // toEqual on the whole set also rejects headers out of scope (HSTS, Permissions-Policy).
    it.each(["/", "/2f", "/2f/skills", "/3f/portfolios/climbinsight", "/1f/contact", "/no-such-page/at/all"])(
        "adds exactly the four security headers to %s",
        async (pathname) => {
            expect(await headersFor(pathname)).toEqual({
                "content-security-policy": "frame-ancestors 'none'",
                "x-frame-options": "DENY",
                "x-content-type-options": "nosniff",
                "referrer-policy": "strict-origin-when-cross-origin",
            })
        },
    )

    it("limits only frame-ancestors in the CSP, so scripts and other sources keep loading", async () => {
        const csp = (await headersFor("/"))["content-security-policy"] ?? ""
        const directives = csp
            .split(";")
            .map((directive) => directive.trim().split(/\s+/)[0])
            .filter((name) => name !== "")
        expect(directives).toEqual(["frame-ancestors"])
    })
})

describe("next.config.mjs poweredByHeader", () => {
    it("is false, so X-Powered-By is not sent", () => {
        expect(nextConfig.poweredByHeader).toBe(false)
    })
})
