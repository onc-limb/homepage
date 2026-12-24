import { floorPeek } from "@/components/building/floor-peek"
import { LogList } from "@/components/ds/LogList"
import { Page } from "@/components/ds/Page"
import type { FloorGroup } from "@/lib/building/floors"
import type { Note } from "@/lib/notes"
import { noteDate, noteDescription, noteHref } from "@/lib/notes-meta"

/** ノートと本棚の一覧ページ。並びと公開の絞り込みは lib/notes が持つ */
export async function NoteListPage({ group, notes }: { group: FloorGroup; notes: Note[] }) {
    const items = notes.map((note) => ({
        id: note.id,
        date: noteDate(note),
        title: note.title,
        description: noteDescription(note),
        href: noteHref(note),
    }))
    return (
        <main className="flex-1">
            <Page title={group.name} command={group.command} peek={await floorPeek(group.slug)}>
                <LogList items={items} />
            </Page>
        </main>
    )
}
