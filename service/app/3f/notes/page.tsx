import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { NoteListPage } from "@/components/notes/NoteListPage"
import { findGroup } from "@/lib/building/floors"
import { getThoughtNotes } from "@/lib/notes"
import { createPageMetadata } from "@/lib/seo"

const group = findGroup("notes")

export const metadata: Metadata = createPageMetadata({
    title: group.name,
    description: "考えたことを書き留めたノートの一覧です。",
    path: group.url,
})

export default function NotesPage() {
    const notes = getThoughtNotes()
    if (notes.length === 0) notFound()
    return NoteListPage({ group, notes })
}
