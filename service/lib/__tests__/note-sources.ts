import type { NoteSource } from "@/lib/notes"

/**
 * Sample md of docs/notes, in the shape require.context gives them (lib/notes parses them).
 * vitest stubs require.context, so the tests pass these to parseNoteSources through a mock of lib/notes;
 * no sample md is placed in docs/notes.
 */

type NoteFields = { id: string; title?: string; topics?: string[]; updatedAt?: string; publish?: boolean }

const source = (
    folder: "thoughts" | "books",
    { id, title = `title ${id}`, topics = [], updatedAt = "2026-01-02T00:00:00+09:00", publish = true }: NoteFields,
    kindLines: string[],
): NoteSource => ({
    key: `./${folder}/${id}.md`,
    raw: [
        "---",
        `id: ${JSON.stringify(id)}`,
        `title: ${JSON.stringify(title)}`,
        `topics: ${JSON.stringify(topics)}`,
        'createdAt: "2026-01-01T00:00:00+09:00"',
        `updatedAt: ${JSON.stringify(updatedAt)}`,
        `publish: ${publish}`,
        ...kindLines,
        "---",
        "本文",
        "",
    ].join("\n"),
})

export const thoughtSource = (fields: NoteFields): NoteSource => source("thoughts", fields, ["kind: thought"])

export const bookSource = ({ author, ...fields }: NoteFields & { author: string }): NoteSource =>
    source("books", fields, ["kind: book", `author: ${JSON.stringify(author)}`])
