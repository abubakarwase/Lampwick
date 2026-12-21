import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface Folder {
  id: number;
  path: string;
}

export interface BookSummary {
  id: number;
  title: string;
  author: string | null;
  publisher: string | null;
  path: string;
  coverUrl: string | null;
  wordCount: number;
  percent: number;
  chapterIdx: number | null;
  chapterTitle: string | null;
  addedAt: number;
  openedAt: number | null;
  finishedAt: number | null;
  missing: boolean;
}

export interface Section {
  level: number;
  text: string;
  anchor: string;
  block: number;
  wordsBefore: number;
}

export interface ChapterInfo {
  idx: number;
  href: string;
  title: string | null;
  url: string;
  wordCount: number;
  linear: boolean;
  sections: Section[];
}

export interface BookDetail extends BookSummary {
  chapters: ChapterInfo[];
}

export interface TocEntry {
  depth: number;
  label: string;
  chapterIdx: number | null;
  anchor: string | null;
}

export interface Progress {
  chapterIdx: number;
  block: number;
  blockOffset: number;
  percent: number;
  updatedAt: number;
}

export interface Bookmark {
  id: number;
  chapterIdx: number;
  block: number;
  label: string | null;
  createdAt: number;
}

export type HighlightColor = "yellow" | "blue" | "green" | "pink";

export interface Highlight {
  id: number;
  bookId: number;
  chapterIdx: number;
  chapterHref: string | null;
  startBlock: number;
  startOffset: number;
  endBlock: number;
  endOffset: number;
  text: string;
  color: HighlightColor;
  note: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface LibraryHighlight extends Highlight {
  bookTitle: string;
  bookAuthor: string | null;
  bookMissing: boolean;
  chapterTitle: string | null;
}

export interface SearchHit {
  bookId: number;
  chapterIdx: number;
  block: number;
  snippet: string;
}

export interface BookSearchHit extends SearchHit {
  bookTitle: string;
  bookMissing: boolean;
  chapterTitle: string | null;
}

export interface GlobalSearch {
  highlights: LibraryHighlight[];
  hits: BookSearchHit[];
}

export interface OpenTarget {
  chapterIdx: number;
  block: number;
  query?: string;
}

export interface ImportErrorEvent {
  path: string;
  message: string;
}

export function listFolders(): Promise<Folder[]> {
  return invoke<Folder[]>("list_folders");
}

export function addFolder(path: string): Promise<Folder> {
  return invoke<Folder>("add_folder", { path });
}

export function removeFolder(id: number): Promise<void> {
  return invoke<void>("remove_folder", { id });
}

export function refreshLibrary(): Promise<number> {
  return invoke<number>("refresh_library");
}

export function listBooks(): Promise<BookSummary[]> {
  return invoke<BookSummary[]>("list_books");
}

export function getBook(id: number): Promise<BookDetail> {
  return invoke<BookDetail>("get_book", { id });
}

export function getToc(bookId: number): Promise<TocEntry[]> {
  return invoke<TocEntry[]>("get_toc", { bookId });
}

export function getProgress(bookId: number): Promise<Progress | null> {
  return invoke<Progress | null>("get_progress", { bookId });
}

export function setProgress(
  bookId: number,
  chapterIdx: number,
  block: number,
  blockOffset: number,
  percent: number,
): Promise<void> {
  return invoke<void>("set_progress", {
    bookId,
    chapterIdx,
    block,
    blockOffset,
    percent,
  });
}

export function listBookmarks(bookId: number): Promise<Bookmark[]> {
  return invoke<Bookmark[]>("list_bookmarks", { bookId });
}

export function addBookmark(
  bookId: number,
  chapterIdx: number,
  block: number,
  label: string | null,
): Promise<Bookmark> {
  return invoke<Bookmark>("add_bookmark", {
    bookId,
    chapterIdx,
    block,
    label,
  });
}

export function deleteBookmark(id: number): Promise<void> {
  return invoke<void>("delete_bookmark", { id });
}

export function setFinished(bookId: number, finished: boolean): Promise<void> {
  return invoke<void>("set_finished", { bookId, finished });
}

export function listHighlights(bookId: number): Promise<Highlight[]> {
  return invoke<Highlight[]>("list_highlights", { bookId });
}

export function addHighlight(
  bookId: number,
  chapterIdx: number,
  startBlock: number,
  startOffset: number,
  endBlock: number,
  endOffset: number,
  text: string,
  color: HighlightColor,
  note: string | null,
): Promise<Highlight> {
  return invoke<Highlight>("add_highlight", {
    bookId,
    chapterIdx,
    startBlock,
    startOffset,
    endBlock,
    endOffset,
    text,
    color,
    note,
  });
}

export function updateHighlight(
  id: number,
  color: HighlightColor,
  note: string | null,
): Promise<Highlight> {
  return invoke<Highlight>("update_highlight", { id, color, note });
}

export function reanchorHighlight(
  id: number,
  chapterIdx: number,
  startBlock: number,
  startOffset: number,
  endBlock: number,
  endOffset: number,
): Promise<void> {
  return invoke<void>("reanchor_highlight", {
    id,
    chapterIdx,
    startBlock,
    startOffset,
    endBlock,
    endOffset,
  });
}

export function deleteHighlight(id: number): Promise<void> {
  return invoke<void>("delete_highlight", { id });
}

export function listAllHighlights(): Promise<LibraryHighlight[]> {
  return invoke<LibraryHighlight[]>("list_all_highlights");
}

export function searchBook(bookId: number, query: string): Promise<SearchHit[]> {
  return invoke<SearchHit[]>("search_book", { bookId, query });
}

export function searchAll(query: string): Promise<GlobalSearch> {
  return invoke<GlobalSearch>("search_all", { query });
}

export function onLibraryChanged(cb: () => void): Promise<UnlistenFn> {
  return listen("library-changed", () => cb());
}

export function onImportError(
  cb: (payload: ImportErrorEvent) => void,
): Promise<UnlistenFn> {
  return listen<ImportErrorEvent>("import-error", (event) => cb(event.payload));
}

export function perfMark(label: string, ms?: number): void {
  void invoke("perf_mark", { label, ms: ms ?? null }).catch(() => {});
}
