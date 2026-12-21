import { useCallback, useEffect, useRef, useState } from "react";
import { homeDir } from "@tauri-apps/api/path";
import {
  addFolder as apiAddFolder,
  listBooks,
  listFolders,
  onLibraryChanged,
  refreshLibrary as apiRefreshLibrary,
  removeFolder as apiRemoveFolder,
  type BookSummary,
  type Folder,
} from "@/lib/api";

export interface UseLibraryResult {
  folders: Folder[] | null;
  books: BookSummary[];
  home: string;
  addFolder: (path: string) => Promise<void>;
  removeFolder: (id: number) => Promise<void>;
  refreshLibrary: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function useLibrary(): UseLibraryResult {
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [home, setHome] = useState("");

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const dirtyRef = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlightRef.current) {
      dirtyRef.current = true;
      return;
    }

    inFlightRef.current = true;
    try {
      do {
        dirtyRef.current = false;
        const [nextFolders, nextBooks] = await Promise.all([
          listFolders(),
          listBooks(),
        ]);
        if (mountedRef.current) {
          setFolders(nextFolders);
          setBooks(nextBooks);
        }
      } while (dirtyRef.current && mountedRef.current);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    const loadInitial = async () => {
      inFlightRef.current = true;
      try {
        const [initialFolders, initialBooks, resolvedHome] = await Promise.all([
          listFolders(),
          listBooks(),
          homeDir().catch(() => ""),
        ]);
        if (mountedRef.current) {
          setFolders(initialFolders);
          setBooks(initialBooks);
          setHome(resolvedHome);
        }
      } finally {
        inFlightRef.current = false;
      }

      if (dirtyRef.current && mountedRef.current) {
        await refresh();
      }
    };

    void loadInitial();

    const unlistenPromise = onLibraryChanged(() => {
      void refresh();
    });

    return () => {
      mountedRef.current = false;
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [refresh]);

  const addFolder = useCallback(
    async (path: string) => {
      await apiAddFolder(path);
      await refresh();
    },
    [refresh],
  );

  const removeFolder = useCallback(
    async (id: number) => {
      await apiRemoveFolder(id);
      await refresh();
    },
    [refresh],
  );

  const refreshLibrary = useCallback(async () => {
    await apiRefreshLibrary();
    await refresh();
  }, [refresh]);

  return {
    folders,
    books,
    home,
    addFolder,
    removeFolder,
    refreshLibrary,
    refresh,
  };
}
