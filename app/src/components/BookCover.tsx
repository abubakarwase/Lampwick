import { memo, useState } from "react";
import { coverColor, surnames } from "@/lib/library";

export type BookCoverSize = "2xs" | "xs" | "sm" | "md" | "lg";

interface BookCoverProps {
  id: number;
  title: string;
  author: string | null;
  coverUrl: string | null;
  size: BookCoverSize;
}

const SIZE_STYLES: Record<
  BookCoverSize,
  {
    box: string;
    radius: string;
    padding: string;
    insetShadow: string;
    outerShadow?: string;
  }
> = {
  lg: {
    box: "w-full aspect-[2/3]",
    radius: "rounded-[6px]",
    padding: "px-[14px] py-4",
    insetShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
    outerShadow: "0 1px 2px rgba(0,0,0,0.06), 0 4px 12px rgba(0,0,0,0.08)",
  },
  md: {
    box: "h-[164px] w-[112px] flex-none",
    radius: "rounded-[6px]",
    padding: "px-3 py-[14px]",
    insetShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
  },
  sm: {
    box: "h-[100px] w-[68px] flex-none",
    radius: "rounded-[4px]",
    padding: "p-2",
    insetShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
  },
  xs: {
    box: "h-[60px] w-[40px] flex-none",
    radius: "rounded-[3px]",
    padding: "",
    insetShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
  },
  "2xs": {
    box: "h-[46px] w-[32px] flex-none",
    radius: "rounded-[3px]",
    padding: "",
    insetShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
  },
};

export const BookCover = memo(function BookCover({
  id,
  title,
  author,
  coverUrl,
  size,
}: BookCoverProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const spec = SIZE_STYLES[size];
  const showImage = coverUrl !== null && failedUrl !== coverUrl;
  const fullShadow = spec.outerShadow
    ? `${spec.insetShadow}, ${spec.outerShadow}`
    : spec.insetShadow;

  if (showImage && size === "lg") {
    const isLoaded = loadedUrl === coverUrl;
    return (
      <div
        aria-hidden="true"
        className={`relative w-full ${isLoaded ? "" : "aspect-[2/3]"}`}
      >
        <span className="absolute inset-0 z-10" />
        <img
          src={coverUrl}
          loading="lazy"
          decoding="async"
          alt=""
          onLoad={() => setLoadedUrl(coverUrl)}
          onError={() => setFailedUrl(coverUrl)}
          draggable={false}
          className={`block h-auto w-full cursor-[inherit] select-none ${spec.radius}`}
          style={{
            boxShadow: spec.outerShadow,
            outline: "1px solid rgba(0,0,0,0.08)",
            outlineOffset: "-1px",
          }}
        />
      </div>
    );
  }

  if (showImage) {
    return (
      <div
        aria-hidden="true"
        className={`relative box-border overflow-hidden ${spec.box} ${spec.radius}`}
        style={
          spec.outerShadow ? { boxShadow: spec.outerShadow } : undefined
        }
      >
        <img
          src={coverUrl}
          loading="lazy"
          decoding="async"
          alt=""
          onError={() => setFailedUrl(coverUrl)}
          className="absolute inset-0 size-full object-cover"
        />
        <span
          className={`absolute inset-0 ${spec.radius}`}
          style={{ boxShadow: spec.insetShadow }}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`box-border flex flex-col text-white ${
        size === "lg" || size === "md" ? "justify-between" : ""
      } ${spec.box} ${spec.radius} ${spec.padding}`}
      style={{
        background: coverColor(id),
        boxShadow: fullShadow,
      }}
    >
      {size === "lg" && (
        <>
          <div className="line-clamp-5 font-serif text-[18px] leading-[1.2] font-semibold">
            {title}
          </div>
          {author && (
            <div className="flex flex-col gap-[6px]">
              <span className="h-[2px] w-6 bg-white/70" />
              <span className="line-clamp-2 text-[11px] opacity-90">
                {author}
              </span>
            </div>
          )}
        </>
      )}

      {size === "md" && (
        <>
          <div className="line-clamp-5 font-serif text-[15px] leading-[1.2] font-semibold">
            {title}
          </div>
          {author && (
            <div className="truncate text-[10px] opacity-85">
              {surnames(author)}
            </div>
          )}
        </>
      )}

      {size === "sm" && (
        <div
          className={`line-clamp-6 font-serif leading-[1.2] font-semibold ${
            title.length > 20 ? "text-[10px]" : "text-[11px]"
          }`}
        >
          {title}
        </div>
      )}
    </div>
  );
});
