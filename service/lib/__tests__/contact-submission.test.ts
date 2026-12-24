import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { limit, getCloudflareContext, headers } = vi.hoisted(() => ({
    limit: vi.fn(),
    getCloudflareContext: vi.fn(),
    headers: vi.fn(),
}))

// data-access と通知経路をモックし、送信フローの分岐だけを検証する。
vi.mock("@/lib/contacts", () => ({
    createContact: vi.fn(async () => ({ id: 7 })),
    markContactNotified: vi.fn(async () => undefined),
}))

vi.mock("@/lib/notify", () => ({
    notifyContact: vi.fn(async () => ({
        slack: { delivered: true, skipped: false },
        email: { delivered: true, skipped: false },
    })),
}))

// 送信回数の確認は、外部の境界（Worker の env とリクエストヘッダ）だけを差し替える。
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext }))
vi.mock("next/headers", () => ({ headers }))

import { CONTACT_EMAIL } from "@/lib/constants"
import { createContact, markContactNotified } from "@/lib/contacts"
import { notifyContact } from "@/lib/notify"
import { submitContact } from "@/lib/contact-submission"
import { FORM_STARTED_AT_FIELD, HONEYPOT_FIELD } from "@/lib/validations/contact"

const VALID = {
    name: "尾長 聡",
    email: "someone@example.com",
    company: "Example Inc.",
    category: "work",
    message: "新規プロダクトの実装をご相談させてください。",
}

/** 人間が普通に記入した状態のフォーム（開いてから十分に時間が経っている）。 */
function buildFormData(overrides: Record<string, string> = {}) {
    const formData = new FormData()
    for (const [key, value] of Object.entries({ ...VALID, ...overrides })) {
        formData.set(key, value)
    }
    formData.set(FORM_STARTED_AT_FIELD, String(Date.now() - 60_000))
    return formData
}

const CLIENT_IP = "203.0.113.5"

beforeEach(() => {
    vi.clearAllMocks()
    limit.mockResolvedValue({ success: true })
    getCloudflareContext.mockReturnValue({
        env: { CONTACT_RATE_LIMITER: { limit } },
    })
    headers.mockResolvedValue(new Headers({ "cf-connecting-ip": CLIENT_IP }))
})

describe("submitContact（正常系）", () => {
    it("入力を保存し、通知したうえで成功を返す", async () => {
        const result = await submitContact(buildFormData())

        expect(result).toEqual({ status: "success" })
        expect(createContact).toHaveBeenCalledWith({
            name: VALID.name,
            email: VALID.email,
            company: VALID.company,
            category: "work",
            message: VALID.message,
        })
        expect(notifyContact).toHaveBeenCalledTimes(1)
    })

    it("通知には相談種別の表示名と保存した id を渡す", async () => {
        await submitContact(buildFormData())

        expect(notifyContact).toHaveBeenCalledWith(
            expect.objectContaining({ id: 7, categoryLabel: "お仕事のご相談" })
        )
    })

    it("通知の到達状況を記録する", async () => {
        await submitContact(buildFormData())

        expect(markContactNotified).toHaveBeenCalledWith(7, {
            slack: true,
            email: true,
        })
    })

    it("本文の途中の改行はそのまま保存と通知に渡す", async () => {
        const message = "1 行目のご相談です。\n2 行目の補足です。"

        await submitContact(buildFormData({ message }))

        expect(createContact).toHaveBeenCalledWith(
            expect.objectContaining({ message })
        )
        expect(notifyContact).toHaveBeenCalledWith(
            expect.objectContaining({ message })
        )
    })

    it("会社名が未入力なら null として保存する", async () => {
        await submitContact(buildFormData({ company: "" }))

        expect(createContact).toHaveBeenCalledWith(
            expect.objectContaining({ company: null })
        )
    })
})

describe("submitContact（通知が失敗しても送信は成功扱い）", () => {
    it("全経路が失敗しても success を返し、記録には失敗を残す", async () => {
        vi.mocked(notifyContact).mockResolvedValueOnce({
            slack: { delivered: false, skipped: false },
            email: { delivered: false, skipped: true },
        })

        const result = await submitContact(buildFormData())

        // 内容は保存済みなので、送信者にエラーを見せる必要はない
        expect(result).toEqual({ status: "success" })
        expect(markContactNotified).toHaveBeenCalledWith(7, {
            slack: false,
            email: false,
        })
    })

    it("到達状況の記録に失敗しても success を返す", async () => {
        vi.mocked(markContactNotified).mockRejectedValueOnce(new Error("db down"))

        const result = await submitContact(buildFormData())

        expect(result).toEqual({ status: "success" })
    })
})

describe("submitContact（スパム対策）", () => {
    it("honeypot に値が入っていたら保存せず、成功を装って破棄する", async () => {
        const formData = buildFormData()
        formData.set(HONEYPOT_FIELD, "http://spam.example")

        const result = await submitContact(formData)

        // ボットに検知させないため、エラーではなく成功を返す
        expect(result).toEqual({ status: "success" })
        expect(createContact).not.toHaveBeenCalled()
        expect(notifyContact).not.toHaveBeenCalled()
    })

    it("開いた直後の送信は拒否し、入力値を返す", async () => {
        const formData = buildFormData()
        formData.set(FORM_STARTED_AT_FIELD, String(Date.now()))

        const result = await submitContact(formData)

        expect(result.status).toBe("error")
        if (result.status === "error") {
            expect(result.values.name).toBe(VALID.name)
        }
        expect(createContact).not.toHaveBeenCalled()
    })
})

describe("submitContact（異常系）", () => {
    it("入力が不正ならフィールドごとのエラーと入力値を返す", async () => {
        const result = await submitContact(
            buildFormData({ email: "not-an-email", message: "短い" })
        )

        expect(result.status).toBe("error")
        if (result.status === "error") {
            expect(result.fieldErrors).toHaveProperty("email")
            expect(result.fieldErrors).toHaveProperty("message")
            // 再入力させないよう、送信された値をそのまま返す
            expect(result.values.email).toBe("not-an-email")
            expect(result.values.name).toBe(VALID.name)
        }
        expect(createContact).not.toHaveBeenCalled()
    })

    it.each([
        ["name", "お名前は改行などを含まない1行で入力してください"],
        ["company", "会社・組織名は改行などを含まない1行で入力してください"],
    ] as const)(
        "%s の途中に改行があれば、保存も通知もしない",
        async (field, message) => {
            const result = await submitContact(
                buildFormData({ [field]: "前\n後" })
            )

            expect(result.status).toBe("error")
            if (result.status === "error") {
                expect(result.fieldErrors?.[field]).toEqual([message])
            }
            expect(createContact).not.toHaveBeenCalled()
            expect(notifyContact).not.toHaveBeenCalled()
        }
    )

    it("保存に失敗したらメールでの連絡先を案内し、通知は行わない", async () => {
        vi.mocked(createContact).mockRejectedValueOnce(new Error("db down"))

        const result = await submitContact(buildFormData())

        expect(result.status).toBe("error")
        if (result.status === "error") {
            expect(result.message).toContain("@")
            expect(result.values.name).toBe(VALID.name)
        }
        expect(notifyContact).not.toHaveBeenCalled()
    })
})

describe("submitContact（送信回数の制限）", () => {
    const consoleSpies = (["debug", "info", "warn", "error"] as const).map(
        (level) => vi.spyOn(console, level)
    )
    const warn = consoleSpies[2]

    beforeEach(() => {
        consoleSpies.forEach((spy) => spy.mockImplementation(() => {}))
    })

    afterEach(() => {
        consoleSpies.forEach((spy) => spy.mockReset())
    })

    function loggedText() {
        return JSON.stringify(consoleSpies.flatMap((spy) => spy.mock.calls))
    }

    it("上限の内なら 1 回だけ数え、保存と通知をして成功を返す", async () => {
        const result = await submitContact(buildFormData())

        expect(result).toEqual({ status: "success" })
        expect(limit).toHaveBeenCalledTimes(1)
        expect(createContact).toHaveBeenCalledTimes(1)
        expect(notifyContact).toHaveBeenCalledTimes(1)
    })

    it("上限を超えたら保存も通知もせず、入力値を返す", async () => {
        limit.mockResolvedValue({ success: false })

        const result = await submitContact(buildFormData())

        expect(result).toMatchObject({ status: "error", values: VALID })
        expect(createContact).not.toHaveBeenCalled()
        expect(notifyContact).not.toHaveBeenCalled()
    })

    it("上限を超えたら、時間をおいた再送とメールでの連絡を案内する", async () => {
        limit.mockResolvedValue({ success: false })

        const result = await submitContact(buildFormData())

        expect(result).toMatchObject({
            status: "error",
            message: expect.stringContaining("時間をおいて"),
        })
        expect(result).toMatchObject({
            message: expect.stringContaining(CONTACT_EMAIL),
        })
    })

    it("上限を超えたとき、送信元の IP を画面にもログにも出さない", async () => {
        limit.mockResolvedValue({ success: false })

        const result = await submitContact(buildFormData())

        expect(result.status).toBe("error")
        expect(JSON.stringify(result)).not.toContain(CLIENT_IP)
        expect(loggedText()).not.toContain(CLIENT_IP)
    })

    it.each([
        {
            name: "binding が無い",
            arrange: () => getCloudflareContext.mockReturnValue({ env: {} }),
        },
        {
            name: "limit() が例外を投げた",
            // 例外の文に IP が入っていても、ログへ写さないことを確かめる
            arrange: () =>
                limit.mockRejectedValue(new Error(`failed for ${CLIENT_IP}`)),
        },
        {
            name: "送信元の IP が取れない",
            arrange: () => headers.mockResolvedValue(new Headers()),
        },
    ])(
        "$name ときは受け付け、IP を含まない warn を 1 行残す",
        async ({ arrange }) => {
            arrange()

            const result = await submitContact(buildFormData())

            expect(result).toEqual({ status: "success" })
            expect(createContact).toHaveBeenCalledTimes(1)
            expect(notifyContact).toHaveBeenCalledTimes(1)
            expect(warn).toHaveBeenCalledTimes(1)
            expect(loggedText()).not.toContain(CLIENT_IP)
        }
    )

    it.each([
        ["honeypot に値がある", HONEYPOT_FIELD, "http://spam.example"],
        ["入力が不正な", "email", "not-an-email"],
    ])("%s送信は数えない", async (_name, field, value) => {
        await submitContact(buildFormData({ [field]: value }))

        expect(limit).not.toHaveBeenCalled()
    })

    it("開いた直後の送信は数えない", async () => {
        const formData = buildFormData()
        formData.set(FORM_STARTED_AT_FIELD, String(Date.now()))

        await submitContact(formData)

        expect(limit).not.toHaveBeenCalled()
    })
})
