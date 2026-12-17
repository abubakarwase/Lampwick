export function TitleBar() {
  return (
    <div
      data-tauri-drag-region
      className="relative flex h-[38px] flex-none items-center border-b border-border bg-titlebar px-4 select-none"
    >
      <div className="pointer-events-none absolute inset-x-0 text-center text-[13px] font-semibold text-titlebar-foreground">
        Lampwick
      </div>
    </div>
  );
}
