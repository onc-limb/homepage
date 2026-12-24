import fs from "node:fs"
import path from "node:path"
import ts from "typescript"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { limit, getCloudflareContext, headers } = vi.hoisted(() => ({
    limit: vi.fn(),
    getCloudflareContext: vi.fn(),
    headers: vi.fn(),
}))

// 外部の境界（Worker の env とリクエストヘッダ）だけを差し替える。
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext }))
vi.mock("next/headers", () => ({ headers }))

import {
    CONTACT_RATE_LIMIT_BINDING,
    isContactRateLimited,
    toRateLimitKey,
} from "@/lib/contact-rate-limit"

describe("toRateLimitKey", () => {
    it("IPv4 はそのままキーにする", () => {
        expect(toRateLimitKey("203.0.113.5")).toBe("203.0.113.5")
    })

    it("隣り合う IPv4 はまとめない", () => {
        expect(toRateLimitKey("203.0.113.5")).not.toBe(
            toRateLimitKey("203.0.113.6")
        )
    })

    it.each([
        ["2001:db8:0:1::1", "2001:0DB8:0000:0001:0000:0000:0000:0002"],
        ["2001:db8::1:0:0:0:1", "2001:db8:0:1:0:0:0:1"],
        ["::1", "0:0:0:0:0:0:0:2"],
        ["2001:db8:0:1::1", "2001:db8:0:1:ffff:ffff:ffff:ffff"],
    ])("同じ /64 の %s と %s は同じキーになる", (a, b) => {
        const key = toRateLimitKey(a)

        // どちらも読めずに null で一致した場合を、合格にしない
        expect(key).not.toBeNull()
        expect(toRateLimitKey(b)).toBe(key)
    })

    it.each([
        ["2001:db8:0:1::1", "2001:db8:0:2::1"],
        ["2001:db8::1", "2001:db8:0:1::1"],
    ])("違う /64 の %s と %s は違うキーになる", (a, b) => {
        expect(toRateLimitKey(a)).not.toBe(toRateLimitKey(b))
    })
})

describe("isContactRateLimited", () => {
    const warn = vi.spyOn(console, "warn")

    beforeEach(() => {
        vi.clearAllMocks()
        warn.mockImplementation(() => {})
        limit.mockResolvedValue({ success: true })
        getCloudflareContext.mockReturnValue({
            env: { [CONTACT_RATE_LIMIT_BINDING]: { limit } },
        })
        headers.mockResolvedValue(
            new Headers({ "cf-connecting-ip": "203.0.113.5" })
        )
    })

    afterEach(() => {
        warn.mockReset()
    })

    it("x-forwarded-for があっても cf-connecting-ip の値をキーにする", async () => {
        headers.mockResolvedValue(
            new Headers({
                "cf-connecting-ip": "203.0.113.5",
                "x-forwarded-for": "198.51.100.9",
            })
        )

        await isContactRateLimited()

        expect(limit.mock.calls).toEqual([[{ key: "203.0.113.5" }]])
    })

    it("同じ /64 の IPv6 からの送信は、同じキーで数える", async () => {
        headers.mockResolvedValueOnce(
            new Headers({ "cf-connecting-ip": "2001:db8:0:1::1" })
        )
        headers.mockResolvedValueOnce(
            new Headers({ "cf-connecting-ip": "2001:db8:0:1::2" })
        )

        await isContactRateLimited()
        await isContactRateLimited()

        expect(limit).toHaveBeenCalledTimes(2)
        expect(limit.mock.calls[1]).toEqual(limit.mock.calls[0])
    })

    it.each([
        {
            name: "リクエストの外で headers() が例外を投げた",
            arrange: () =>
                headers.mockRejectedValue(new Error("outside a request scope")),
        },
        {
            name: "x-forwarded-for しか無い",
            arrange: () =>
                headers.mockResolvedValue(
                    new Headers({ "x-forwarded-for": "198.51.100.9" })
                ),
        },
        {
            name: "cf-connecting-ip が IP として読めない",
            arrange: () =>
                headers.mockResolvedValue(
                    new Headers({ "cf-connecting-ip": "not-an-ip" })
                ),
        },
        {
            name: "getCloudflareContext() が例外を投げた",
            arrange: () =>
                getCloudflareContext.mockImplementation(() => {
                    throw new Error("no cloudflare context")
                }),
        },
    ])("$name ときは、数えずに通し warn を 1 行残す", async ({ arrange }) => {
        arrange()

        expect(await isContactRateLimited()).toBe(false)
        expect(limit).not.toHaveBeenCalled()
        expect(warn).toHaveBeenCalledTimes(1)
    })
})

describe("wrangler.jsonc の ratelimits", () => {
    it("コードと同じ名前の binding を、60 秒に 5 回で設定する", () => {
        const file = path.resolve(__dirname, "../../wrangler.jsonc")
        const { config, error } = ts.parseConfigFileTextToJson(
            file,
            fs.readFileSync(file, "utf-8")
        )

        expect(error).toBeUndefined()
        expect(config.ratelimits).toEqual([
            {
                name: CONTACT_RATE_LIMIT_BINDING,
                namespace_id: "1001",
                simple: { limit: 5, period: 60 },
            },
        ])
    })
})
