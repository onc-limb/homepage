"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import { PROSE_TEXT } from "@/components/ds/prose-styles"

import { isWalkFailureShown, subscribeLodgeView } from "./lodge-view"

const LINE = "3D を表示できなかったので、攻略本を開きました"
// The line comes in after the info center has stopped being inert, or it may not be read out.
const READ_OUT_DELAY_MS = 100

/** Says why the guidebook is open when the walk could not be drawn. */
export function WalkFailure() {
    const failed = useSyncExternalStore(subscribeLodgeView, isWalkFailureShown, () => false)
    const [told, setTold] = useState(false)

    useEffect(() => {
        if (!failed) return
        const timer = setTimeout(() => setTold(true), READ_OUT_DELAY_MS)
        return () => {
            clearTimeout(timer)
            setTold(false)
        }
    }, [failed])

    return (
        // An element that appears together with its text may not be read out, so it is always here.
        <div role="status">
            {told ? <p className={`mt-ds-2 ${PROSE_TEXT}`}>{LINE}</p> : null}
        </div>
    )
}
