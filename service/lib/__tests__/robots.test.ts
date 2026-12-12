import { afterEach, describe, expect, it, vi } from "vitest"

import robots from "@/app/robots"
import { getGoogleSiteVerification } from "@/lib/seo"

afterEach(() => {
    vi.unstubAllEnvs()
})

describe("robots", () => {
    it("allows public pages and blocks the api routes", () => {
        expect(robots()).toEqual({
            rules: {
                userAgent: "*",
                allow: "/",
                disallow: ["/api"],
            },
            sitemap: "https://onc-limb.com/sitemap.xml",
        })
    })
})

describe("Google site verification", () => {
    it("is omitted when the environment variable is not configured", () => {
        vi.stubEnv("GOOGLE_SITE_VERIFICATION", "")
        expect(getGoogleSiteVerification()).toBeUndefined()
    })

    it("uses a trimmed environment value when configured", () => {
        vi.stubEnv("GOOGLE_SITE_VERIFICATION", " verification-token ")
        expect(getGoogleSiteVerification()).toEqual({
            google: "verification-token",
        })
    })
})
