"use client"

import Header from "@/components/header"
import Footer from "@/components/footer"

export default function SiteShell({ children }: { children: React.ReactNode }) {
    // /blog はナビから外すが、ページ自体は残す（/books のページは撤去済み）。
    return (
        <>
            <Header />
            {children}
            <Footer />
        </>
    )
}
