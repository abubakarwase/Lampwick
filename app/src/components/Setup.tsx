import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";

export function HintBox() {
  return (
    <div className="flex items-center gap-[14px] rounded-[12px] border border-dashed border-[#C9C9CF] px-[18px] py-4 text-[13px] text-muted-foreground">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      </svg>
      <span>
        Add .epub files to your readings folder in Finder. New books show up on their own.
      </span>
    </div>
  );
}

interface SetupProps {
  onAddFolder: (path: string) => Promise<void>;
}

export function Setup({ onAddFolder }: SetupProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleChoose = async () => {
    setError(null);
    setBusy(true);
    try {
      const selected = await open({ directory: true, multiple: false });
      if (typeof selected === "string") {
        await onAddFolder(selected);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto bg-background px-6">
      <div className="flex w-full max-w-[440px] flex-col gap-4 text-left">
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="text-primary"
        >
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        </svg>
        <h1 className="m-0 text-[28px] font-semibold tracking-[-0.01em] text-foreground">
          Choose your readings folder
        </h1>
        <p className="m-0 text-[14px] leading-[1.5] text-muted-foreground">
          Lampwick shows the EPUBs in a folder you pick. It never moves or
          changes your files.
        </p>
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleChoose()}
            className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg bg-primary px-4 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-default disabled:opacity-50"
          >
            Choose folder…
          </button>
          {error && (
            <p className="mt-2 mb-0 text-[12px] text-[#C2410C]">{error}</p>
          )}
        </div>
        <HintBox />
      </div>
    </main>
  );
}
