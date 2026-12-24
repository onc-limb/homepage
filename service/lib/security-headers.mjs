/**
 * すべてのパスに付けるセキュリティ用の応答ヘッダ。
 * 値と理由は docs/security-headers.md を参照。
 */

/** @type {{ key: string; value: string }[]} */
export const SECURITY_HEADERS = [
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
]
