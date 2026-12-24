// ノートと本を、紙と一覧ページに出す形へ変える純粋関数だけを置くモジュール。
// lib/notes は md を読み込むので、ここからは型だけを import する。

import { findGroup, toVirtualPath, type GroupSlug } from "./building/floors"
import type { BookNote, Note } from "./notes"

const SEPARATOR = " · "

export const noteGroup = (note: Pick<Note, "kind">): Extract<GroupSlug, "notes" | "books"> =>
    note.kind === "book" ? "books" : "notes"

export const noteHref = (note: Pick<Note, "kind" | "id">): string => `${findGroup(noteGroup(note)).url}/${note.id}`

export const noteVirtualPath = (note: Pick<Note, "kind" | "id">): string => `${toVirtualPath(noteHref(note))}.md`

// 日時の先頭の YYYY-MM-DD。時差の変換はせず、md に書かれた日付のまま出す
const datePart = (dateTime: string): string => dateTime.slice(0, 10)

/** 一覧に出す日付（updatedAt の YYYY-MM-DD） */
export const noteDate = (note: Pick<Note, "updatedAt">): string => datePart(note.updatedAt)

/** 本を読んだ日（readAt の YYYY-MM-DD）。readAt が無ければ undefined */
export const bookReadDate = (book: Pick<BookNote, "readAt">): string | undefined =>
    book.readAt ? datePart(book.readAt) : undefined

/** topics を 1 行にしたもの */
export const noteTopics = (note: Pick<Note, "topics">): string => note.topics.join(SEPARATOR)

/** 紙の一行。本は著者、ノートは topics */
export const noteExcerpt = (note: Note): string =>
    note.kind === "book" ? note.author : noteTopics(note)

/** 一覧の行の説明。topics に、本は著者を先に足す（著者が空の本は topics だけ） */
export const noteDescription = (note: Note): string =>
    (note.kind === "book" ? [note.author, ...note.topics] : note.topics).filter(Boolean).join(SEPARATOR)

/** 詳細ページの説明。本文は解析せず、本は著者と題名、ノートは topics と題名から組み立てる */
export const noteMetaDescription = (note: Note): string =>
    (note.kind === "book" ? [note.author, note.title] : [...note.topics, note.title]).filter(Boolean).join(SEPARATOR)

export type NotePageResolution<T extends Note> = { kind: "found"; note: T; prev?: T; next?: T } | { kind: "missing" }

// 詳細ページの [id] を解決する。notes は 1 つの一覧の公開済みの紙を、一覧の並びで渡す
export function resolveNotePage<T extends Note>(notes: T[], id: string): NotePageResolution<T> {
    const index = notes.findIndex((note) => note.id === id)
    if (index === -1) return { kind: "missing" }
    return { kind: "found", note: notes[index], prev: notes[index - 1], next: notes[index + 1] }
}
