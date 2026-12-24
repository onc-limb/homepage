// ノートと本を、紙と一覧ページに出す形へ変える純粋関数だけを置くモジュール。
// lib/notes は md を読み込むので、ここからは型だけを import する。

import { findGroup, toVirtualPath, type GroupSlug } from "./building/floors"
import type { Note } from "./notes"

const SEPARATOR = " · "

export const noteGroup = (note: Pick<Note, "kind">): Extract<GroupSlug, "notes" | "books"> =>
    note.kind === "book" ? "books" : "notes"

export const noteHref = (note: Pick<Note, "kind" | "id">): string => `${findGroup(noteGroup(note)).url}/${note.id}`

export const noteVirtualPath = (note: Pick<Note, "kind" | "id">): string => `${toVirtualPath(noteHref(note))}.md`

/** 一覧に出す日付（updatedAt の YYYY-MM-DD） */
export const noteDate = (note: Pick<Note, "updatedAt">): string => note.updatedAt.slice(0, 10)

/** 紙の一行。本は著者、ノートは topics */
export const noteExcerpt = (note: Note): string =>
    note.kind === "book" ? note.author : note.topics.join(SEPARATOR)

/** 一覧の行の説明。topics に、本は著者を先に足す（著者が空の本は topics だけ） */
export const noteDescription = (note: Note): string =>
    (note.kind === "book" ? [note.author, ...note.topics] : note.topics).filter(Boolean).join(SEPARATOR)
