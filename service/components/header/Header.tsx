"use client"

import { usePathname, useSelectedLayoutSegment } from "next/navigation"
import { PAGE_WIDTH } from "@/components/ds/page-styles"
import { ThemeToggle } from "@/components/theme"
import { SiteBrand } from "./SiteBrand"
import { SiteNav } from "./SiteNav"
import { MobileNav } from "./MobileNav"

// 存在しない URL の HTML は /_not-found として事前に描くので、usePathname() はサーバーと
// ブラウザー（実際の URL）で違い、hydration が食い違う。useSelectedLayoutSegment() は
// どちらでもこの値を返すので、これで 404 を見分けて同じ形に描く。
const NOT_FOUND_SEGMENT = "/_not-found"

export default function Header() {
    const pathname = usePathname() || "/"
    const isNotFound = useSelectedLayoutSegment() === NOT_FOUND_SEGMENT
    // 案内には、どの項目にも当たらない値を渡す（"/" だと「案内」が今いる項目になる）
    const navPathname = isNotFound ? NOT_FOUND_SEGMENT : pathname
    return (
        <header className="sticky top-0 z-50 border-b border-ds-border bg-ds-bg">
            <div className={`${PAGE_WIDTH} flex flex-wrap items-center gap-x-ds-4 py-ds-2`}>
                <SiteBrand pathname={isNotFound ? "/" : pathname} />
                <SiteNav pathname={navPathname} />
                <div className="ml-auto inline-flex items-center gap-ds-2">
                    <ThemeToggle />
                    <MobileNav pathname={navPathname} />
                </div>
            </div>
        </header>
    )
}
