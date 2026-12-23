import { AdSense } from "@/components/AdSense"
import SiteShell from "@/components/SiteShell"
import { ThemeProvider, themeBootScript } from "@/components/theme"
import { lodgeBootScript } from "@/lib/building/lodge"
import {
    getGoogleSiteVerification,
    SITE_DESCRIPTION,
    SITE_NAME,
    SITE_URL,
} from "@/lib/seo"
import type { Metadata } from "next"

import { DS_FONT_VARIABLES } from "./fonts"
import "./globals.css"

const googleSiteVerification = getGoogleSiteVerification()

export const metadata: Metadata = {
    metadataBase: SITE_URL,
    title: {
        default: SITE_NAME,
        template: `%s | ${SITE_NAME}`,
    },
    description: SITE_DESCRIPTION,
    openGraph: {
        type: "website",
        title: SITE_NAME,
        description: SITE_DESCRIPTION,
        url: "/",
        siteName: SITE_NAME,
        locale: "ja_JP",
        images: [
            {
                url: "/og-default.png",
                width: 1200,
                height: 630,
                alt: "onclimb — Fullstack Engineer / Software Architect",
            },
        ],
    },
    twitter: {
        card: "summary_large_image",
        title: SITE_NAME,
        description: SITE_DESCRIPTION,
        images: ["/og-default.png"],
    },
    icons: {
        icon: "/favicon.ico",
    },
    ...(googleSiteVerification ? { verification: googleSiteVerification } : {}),
}

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode
}>) {
    return (
        <html
            lang="ja"
            data-theme="dark"
            className={DS_FONT_VARIABLES}
            suppressHydrationWarning
        >
            <head>
                {/* Apply persisted theme before hydration to prevent FOUC. */}
                <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
                {/* Decide before hydration whether Home starts on the first screen, and on the walk or the guidebook. */}
                <script dangerouslySetInnerHTML={{ __html: lodgeBootScript }} />
            </head>
            <body className="min-h-screen antialiased">
                <ThemeProvider>
                    <SiteShell>{children}</SiteShell>
                </ThemeProvider>
                <AdSense />
            </body>
        </html>
    )
}
