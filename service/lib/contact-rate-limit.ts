import { headers } from "next/headers"
import { z } from "zod"

import { logger } from "@/lib/logger"

const log = logger.child({ scope: "contact.rate-limit" })

/** wrangler.jsonc の ratelimits に書く binding の名前。 */
export const CONTACT_RATE_LIMIT_BINDING = "CONTACT_RATE_LIMITER"

/**
 * Cloudflare Workers の Rate Limiting バインディング。
 * 型定義パッケージを増やさないよう、使う分だけをここで宣言する。
 */
interface RateLimitBinding {
    limit(options: { key: string }): Promise<{ success: boolean }>
}

/** Worker の env から取り出す。getCloudflareContext() が使えない環境では null。 */
async function getRateLimitBinding(): Promise<RateLimitBinding | null> {
    try {
        const { getCloudflareContext } = await import("@opennextjs/cloudflare")
        const { env } = getCloudflareContext()
        const binding = (env as Record<string, unknown>)[
            CONTACT_RATE_LIMIT_BINDING
        ]
        return (binding as RateLimitBinding | undefined) ?? null
    } catch {
        return null
    }
}

/**
 * 送信元の IP。x-forwarded-for は送信者が書けるので使わない。
 * リクエストの外で headers() が例外を投げたときは、取れないのと同じに扱う。
 */
async function getClientIp(): Promise<string | null> {
    try {
        return (await headers()).get("cf-connecting-ip")
    } catch {
        return null
    }
}

/**
 * IP を、回数を数える単位のキーにする。読めない値は null。
 *
 * IPv4 はそのまま使う。IPv6 は 1 つの利用者が /64 の中の住所を自由に使えるため、
 * 先頭の 64 ビットでまとめる。
 */
export function toRateLimitKey(ip: string): string | null {
    if (z.ipv4().safeParse(ip).success) return ip
    if (!ip.includes(":")) return null

    let normalized: string
    try {
        // URL の解釈に任せて、大文字・先頭の 0・末尾の IPv4 表記をそろえる。
        normalized = new URL(`http://[${ip}]/`).hostname.slice(1, -1)
    } catch {
        return null
    }

    // "::" を省略前の 0 の並びに戻してから、先頭の 4 組を取る。
    const [head, tail] = normalized.split("::")
    const groups = head ? head.split(":") : []
    if (tail !== undefined) {
        const rest = tail ? tail.split(":") : []
        const zeros = Array<string>(8 - groups.length - rest.length).fill("0")
        groups.push(...zeros, ...rest)
    }
    return `${groups.slice(0, 4).join(":")}::/64`
}

/**
 * この送信が、送信元ごとの回数の上限を超えたかを返す。呼ぶたびに 1 回分を数える。
 *
 * 数えられないときは、問い合わせを取りこぼさないことを優先して false を返す。
 * IP はキーにだけ使うので、ログには IP も例外の中身も渡さない。
 */
export async function isContactRateLimited(): Promise<boolean> {
    const binding = await getRateLimitBinding()
    if (!binding) {
        log.warn(
            "Rate Limiting バインディングを取得できないため、送信回数を数えずに受け付けます"
        )
        return false
    }

    const ip = await getClientIp()
    const key = ip === null ? null : toRateLimitKey(ip)
    if (key === null) {
        log.warn("送信元の IP が取れないため、送信回数を数えずに受け付けます")
        return false
    }

    try {
        const { success } = await binding.limit({ key })
        return !success
    } catch {
        log.warn("送信回数の確認に失敗したため、そのまま受け付けます")
        return false
    }
}
