import { notFound } from "next/navigation"
import { ImageResponse } from "next/og"

import { PortfolioOgImage } from "@/components/portfolio"
import { loadOgImageFonts } from "@/lib/og-image"
import { getProjects, projectStaticParams, resolveProjectPage } from "@/lib/portfolio"
import { OG_IMAGE_SIZE } from "@/lib/seo"

type Props = { params: Promise<{ id: string }> }

export const size = OG_IMAGE_SIZE
export const contentType = "image/png"

export function generateStaticParams() {
    return projectStaticParams()
}

export default async function Image({ params }: Props) {
    const { id } = await params
    const resolved = resolveProjectPage(getProjects(), id)
    if (resolved.kind === "missing") notFound()
    return new ImageResponse(<PortfolioOgImage project={resolved.project} />, {
        ...OG_IMAGE_SIZE,
        fonts: await loadOgImageFonts(),
    })
}
