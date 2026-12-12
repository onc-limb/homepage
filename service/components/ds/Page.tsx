import type { ReactNode } from "react"

import { PAGE_TITLE, PAGE_WIDTH } from "./page-styles"

type PageProps = {
    title: string
    /** Gives the h1 this id and lets script focus it (tabindex -1: not in the tab order). */
    titleId?: string
    command?: string
    peek?: ReactNode
    children?: ReactNode
}

/** Page frame: peek, then the `$ command` line, then the h1, then the body. */
export function Page({ title, titleId, command, peek, children }: PageProps) {
    return (
        <div className={`${PAGE_WIDTH} py-ds-5 font-ds text-ds-base leading-ds text-ds-fg`}>
            {peek ? <div className="mb-ds-4">{peek}</div> : null}
            {command ? <p className="font-ds text-ds-sm text-ds-fg-muted">$ {command}</p> : null}
            <h1
                id={titleId}
                tabIndex={titleId === undefined ? undefined : -1}
                className={`mt-ds-2 ${PAGE_TITLE}`}
            >
                {title}
            </h1>
            <div className="mt-ds-4">{children}</div>
        </div>
    )
}
