"use client"

import { useEffect, useId, useRef } from "react"

import { DoorButton } from "@/components/ds/DoorButton"
import { FOCUS_RING } from "@/components/ds/focus-styles"
import { TextLink } from "@/components/ds/TextLink"
import { MUTED_PROSE } from "@/components/ds/text-styles"
import type { FloorId } from "@/lib/building/floors"
import type { Prop } from "@/lib/walk/props"

interface WalkWindowProps {
    prop: Prop
    moves: readonly { floor: FloorId; text: string }[] // 階段の窓だけが持つ
    onMove(floor: FloorId): void
    onClose(): void
    onLeave?(): void // 入口の扉の窓だけが持つ
}

/** 調べた物の窓。上のボタンを使い続けられるように、モーダルにはしない。 */
export function WalkWindow({ prop: { name, description, papers, link }, moves, onMove, onClose, onLeave }: WalkWindowProps) {
    const headingId = useId()
    const heading = useRef<HTMLHeadingElement>(null)

    // 「とじる」に移すと、Enter の押し続けですぐ閉じる
    useEffect(() => heading.current?.focus({ preventScroll: true }), [])

    return (
        // tabIndex は、窓の文字を押してもフォーカスが外へ落ちず、Escape が効くようにするため
        <div
            role="dialog"
            aria-labelledby={headingId}
            tabIndex={-1}
            className="absolute inset-x-ds-2 bottom-ds-2 mx-auto flex max-w-ds-measure flex-col items-start gap-ds-3 overflow-y-auto border-4 border-double border-ds-fg bg-ds-bg p-ds-3 font-ds-prose text-ds-base text-ds-fg"
            style={{ maxHeight: "60%" }}
        >
            <h2 ref={heading} id={headingId} tabIndex={-1} className={`font-ds text-ds-lg font-bold ${FOCUS_RING}`}>
                {name}
            </h2>
            <p>{description}</p>
            {papers.length > 0 ? (
                <ul className="flex flex-col gap-ds-2">
                    {papers.map(({ title, line, href }, index) => (
                        // 同じ URL の紙が並ぶので、並びの順番を key にする
                        <li key={index}>
                            <TextLink href={href}>{title}</TextLink>
                            <p className={MUTED_PROSE}>{line}</p>
                        </li>
                    ))}
                </ul>
            ) : null}
            <div className="flex flex-wrap gap-ds-2">
                {link ? (
                    <DoorButton href={link.href} primary>
                        {link.label}
                    </DoorButton>
                ) : null}
                {moves.map(({ floor, text }) => (
                    <DoorButton key={floor} onClick={() => onMove(floor)} primary>
                        {text}
                    </DoorButton>
                ))}
                {onLeave ? (
                    <DoorButton onClick={onLeave} primary>
                        外に出る
                    </DoorButton>
                ) : null}
                <DoorButton onClick={onClose}>とじる</DoorButton>
            </div>
        </div>
    )
}
