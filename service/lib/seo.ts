import type { Metadata } from "next"

export const SITE_NAME = "onclimb"
export const LODGE_NAME = `${SITE_NAME} 山荘`
export const SITE_DESCRIPTION =
    "ソフトウェアアーキテクトの視点で、設計から実装・運用まで担うフルスタックエンジニア onclimb のポートフォリオ。"
export const SITE_URL = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://onc-limb.com")

/** Size of every Open Graph image (the shared default and the per-project ones). */
export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const

export interface OgImage {
    url: string
    width: number
    height: number
    alt: string
}

const OG_IMAGE: OgImage = {
    url: "/og-default.png",
    ...OG_IMAGE_SIZE,
    alt: "onclimb — Fullstack Engineer / Software Architect",
}

export function absoluteUrl(path: string): string {
    return new URL(path, SITE_URL).toString()
}

export function getGoogleSiteVerification(): Metadata["verification"] | undefined {
    const token = process.env.GOOGLE_SITE_VERIFICATION?.trim()
    return token ? { google: token } : undefined
}

interface PageMetadataInput {
    title: string
    description: string
    path: string
    canonical?: string
    type?: "website" | "article"
    /** Image of og:image and twitter:image. Defaults to the shared /og-default.png */
    image?: OgImage
}

export function createPageMetadata({
    title,
    description,
    path,
    canonical = absoluteUrl(path),
    type = "website",
    image = OG_IMAGE,
}: PageMetadataInput): Metadata {
    const socialTitle = `${title} | ${SITE_NAME}`

    return {
        title,
        description,
        alternates: { canonical },
        openGraph: {
            type,
            title: socialTitle,
            description,
            url: canonical,
            siteName: SITE_NAME,
            locale: "ja_JP",
            images: [image],
        },
        twitter: {
            card: "summary_large_image",
            title: socialTitle,
            description,
            images: [image.url],
        },
    }
}

export function breadcrumbJsonLd(
    items: Array<{ name: string; path: string }>
): Record<string, unknown> {
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: items.map((item, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: item.name,
            item: absoluteUrl(item.path),
        })),
    }
}
