import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { floorPeek } from "@/components/building/floor-peek"
import { NoteDetail, noteDetailMetadata } from "@/components/notes/NoteDetail"
import { findGroup } from "@/lib/building/floors"
import { getThoughtNotes } from "@/lib/notes"
import { noteVirtualPath, resolveNotePage } from "@/lib/notes-meta"

const group = findGroup("notes")

type Props = { params: Promise<{ id: string }> }

export function generateStaticParams() {
    return getThoughtNotes().map(({ id }) => ({ id }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { id } = await params
    const resolved = resolveNotePage(getThoughtNotes(), id)
    return resolved.kind === "found" ? noteDetailMetadata(resolved.note) : {}
}

export default async function Page({ params }: Props) {
    const { id } = await params
    const resolved = resolveNotePage(getThoughtNotes(), id)
    if (resolved.kind === "missing") notFound()
    const peek = await floorPeek(group.slug, noteVirtualPath(resolved.note))
    return <NoteDetail group={group} note={resolved.note} prev={resolved.prev} next={resolved.next} peek={peek} />
}
