import { OG_IMAGE_FONT_FAMILY, OG_IMAGE_FONT_SIZES, OG_IMAGE_TOKENS } from "@/lib/og-image"
import type { Project } from "@/lib/portfolio"
import { LODGE_NAME } from "@/lib/seo"

const LEADING = Number(OG_IMAGE_TOKENS["--ds-leading"])

/** Markup of the per-project Open Graph image. Drawn by ImageResponse, so it uses inline styles with the token values only. */
export function PortfolioOgImage({ project }: { project: Pick<Project, "title" | "description"> }) {
    return (
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                padding: OG_IMAGE_TOKENS["--ds-space-5"],
                backgroundColor: OG_IMAGE_TOKENS["--ds-bg"],
                color: OG_IMAGE_TOKENS["--ds-fg"],
                fontFamily: OG_IMAGE_FONT_FAMILY,
            }}
        >
            <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: OG_IMAGE_FONT_SIZES.title, lineHeight: LEADING }}>{project.title}</div>
                <div
                    style={{
                        display: "flex",
                        marginTop: OG_IMAGE_TOKENS["--ds-space-4"],
                        fontSize: OG_IMAGE_FONT_SIZES.description,
                        lineHeight: LEADING,
                        color: OG_IMAGE_TOKENS["--ds-fg-muted"],
                    }}
                >
                    {project.description}
                </div>
            </div>
            <div style={{ display: "flex", fontSize: OG_IMAGE_FONT_SIZES.site, color: OG_IMAGE_TOKENS["--ds-accent"] }}>{LODGE_NAME}</div>
        </div>
    )
}
