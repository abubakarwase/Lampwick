import { BookCover } from "@/components/BookCover";
import { Progress } from "@/components/ui/progress";
import type { BookSummary } from "@/lib/api";
import { clampPercent, lastRead, timeLeft } from "@/lib/library";

interface ContinueReadingProps {
  books: BookSummary[];
  onOpenBook: (bookId: number) => void;
}

function chapterLabel(book: BookSummary): string {
  const trimmed = book.chapterTitle?.trim();
  return trimmed && trimmed.length > 0
    ? trimmed
    : `Chapter ${(book.chapterIdx ?? 0) + 1}`;
}

export function ContinueReading({ books, onOpenBook }: ContinueReadingProps) {
  if (books.length === 0) return null;

  const first = books[0];
  const rest = books.slice(1, 3);
  const firstPct = Math.round(clampPercent(first.percent));
  const firstChapter = chapterLabel(first);

  return (
    <section aria-labelledby="cont" className="flex flex-col gap-[14px]">
      <h2 id="cont" className="m-0 text-[15px] font-semibold text-foreground">
        Continue reading
      </h2>
      <div className="flex flex-wrap gap-4">
        <div className="box-border flex min-w-0 flex-[2_1_440px] gap-5 rounded-[14px] border border-border bg-white p-[18px]">
          <BookCover
            id={first.id}
            title={first.title}
            author={first.author}
            coverUrl={first.coverUrl}
            size="md"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
            <div className="text-[12px] text-muted-foreground">
              {lastRead(first.openedAt ?? first.addedAt)}
            </div>
            <h3 className="m-0 font-serif text-[19px] font-semibold text-foreground">
              {first.title}
            </h3>
            {first.author && (
              <div className="text-[14px] text-muted-foreground">
                {first.author}
              </div>
            )}
            <div className="mt-[6px] text-[13px] text-[#2B2D33]">
              {firstChapter}
            </div>
            <div className="mt-auto flex flex-col gap-2">
              <Progress
                value={firstPct}
                aria-label="Book progress"
                trackClassName="h-[6px] rounded-[3px] bg-[#ECECEF]"
                indicatorClassName="rounded-[3px] bg-primary"
              />
              <div className="flex flex-wrap items-center justify-between gap-[10px]">
                <span className="text-[13px] text-muted-foreground">
                  <b className="font-semibold text-foreground">
                    {firstPct}% complete
                  </b>{" "}
                  · {timeLeft(first)}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenBook(first.id)}
                  className="inline-flex h-9 cursor-pointer items-center gap-[6px] rounded-lg bg-primary px-4 text-[13px] font-medium text-white transition-colors duration-100 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Resume reading
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>

        {rest.map((book) => {
          const pct = Math.round(clampPercent(book.percent));
          const chapter = chapterLabel(book);

          return (
            <button
              key={book.id}
              type="button"
              onClick={() => onOpenBook(book.id)}
              className="box-border flex min-w-0 flex-[1_1_240px] cursor-pointer gap-[14px] rounded-[14px] border border-border bg-white p-[18px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <BookCover
                id={book.id}
                title={book.title}
                author={book.author}
                coverUrl={book.coverUrl}
                size="sm"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="text-[14px] leading-[1.35] font-semibold text-foreground">
                  {book.title}
                </div>
                {book.author && (
                  <div className="text-[13px] text-muted-foreground">
                    {book.author}
                  </div>
                )}
                <div className="mt-auto flex flex-col gap-[6px]">
                  <Progress
                    value={pct}
                    aria-hidden="true"
                    trackClassName="h-1 rounded-[2px] bg-[#ECECEF]"
                    indicatorClassName="rounded-none bg-primary"
                  />
                  <span className="truncate text-[12px] text-muted-foreground">
                    {pct}% · {chapter}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
