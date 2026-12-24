import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { NoteListPage } from "@/components/notes/NoteListPage"
import { findGroup } from "@/lib/building/floors"
import { getBookNotes } from "@/lib/notes"
import { createPageMetadata } from "@/lib/seo"

const group = findGroup("books")

export const metadata: Metadata = createPageMetadata({
    title: group.name,
    description: "読んだ本について書いたメモの一覧です。",
    path: group.url,
})

export default function BooksPage() {
    const notes = getBookNotes()
    if (notes.length === 0) notFound()
    return NoteListPage({ group, notes })
}
