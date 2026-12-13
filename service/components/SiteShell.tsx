"use client"

import Header from "@/components/header"
import Footer from "@/components/footer"

export default function SiteShell({ children }: { children: React.ReactNode }) {
    // Every page gets the same header and footer (the studio and its own frame are gone).
    return (
        <>
            <Header />
            {children}
            <Footer />
        </>
    )
}
