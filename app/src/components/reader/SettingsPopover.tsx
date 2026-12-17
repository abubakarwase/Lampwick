import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ReaderFont, ReaderSettings, ReaderTheme } from "@/lib/reader";

interface SettingsPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onReset: () => void;
}

const THEME_OPTIONS: readonly {
  value: ReaderTheme;
  label: string;
  bg: string;
  border: string;
}[] = [
  { value: "light", label: "Light", bg: "#FFFFFF", border: "#D4D4D8" },
  { value: "sepia", label: "Sepia", bg: "#F7F1E3", border: "#E4D9C2" },
  { value: "dark", label: "Dark", bg: "#18191C", border: "#2E3036" },
];

function sliderNumber(value: number | readonly number[]): number | null {
  const n = Array.isArray(value) ? value[0] : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function SettingsPopover({
  open,
  onOpenChange,
  settings,
  onChange,
  onReset,
}: SettingsPopoverProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        type="button"
        data-tauri-drag-region="false"
        aria-label="Text settings"
        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border-0 font-serif text-[16px] font-semibold hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
          open
            ? "bg-[var(--rd-active)] text-[var(--rd-heading)]"
            : "bg-transparent text-[var(--rd-control)]"
        }`}
      >
        Aa
      </PopoverTrigger>

      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={8}
        className="w-[280px] gap-4 rounded-[10px] border border-[#E7E7EA] bg-white p-4 text-[#1A1B1F] shadow-[0_8px_24px_rgba(0,0,0,0.12)] ring-0"
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold tracking-[0.06em] text-[#5E6066] uppercase">
              Text size
            </span>
            <span className="text-[12px] text-[#5E6066] tabular-nums">
              {settings.fontSize}px
            </span>
          </div>
          <Slider
            aria-label="Text size"
            min={14}
            max={26}
            step={1}
            value={[settings.fontSize]}
            onValueChange={(val) => {
              const next = sliderNumber(val);
              if (next != null) onChange({ fontSize: next });
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold tracking-[0.06em] text-[#5E6066] uppercase">
              Line spacing
            </span>
            <span className="text-[12px] text-[#5E6066] tabular-nums">
              {settings.lineHeight.toFixed(2)}
            </span>
          </div>
          <Slider
            aria-label="Line spacing"
            min={1.4}
            max={2.0}
            step={0.05}
            value={[settings.lineHeight]}
            onValueChange={(val) => {
              const next = sliderNumber(val);
              if (next != null) {
                onChange({ lineHeight: Math.round(next * 100) / 100 });
              }
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold tracking-[0.06em] text-[#5E6066] uppercase">
              Width
            </span>
            <span className="text-[12px] text-[#5E6066] tabular-nums">
              {settings.width}px
            </span>
          </div>
          <Slider
            aria-label="Width"
            min={560}
            max={840}
            step={20}
            value={[settings.width]}
            onValueChange={(val) => {
              const next = sliderNumber(val);
              if (next != null) onChange({ width: next });
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[12px] font-semibold tracking-[0.06em] text-[#5E6066] uppercase">
            Font
          </span>
          <ToggleGroup
            aria-label="Font"
            value={[settings.font]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "serif" || next === "sans") {
                onChange({ font: next as ReaderFont });
              }
            }}
            className="w-full border-[#E7E7EA]"
          >
            <ToggleGroupItem
              value="serif"
              className="h-9 flex-1 border-[#E7E7EA] font-serif text-[13px] font-medium text-[#3A3C42] aria-pressed:bg-[#E6F2F0] aria-pressed:font-semibold aria-pressed:text-[#0B4F4A]"
            >
              Serif
            </ToggleGroupItem>
            <ToggleGroupItem
              value="sans"
              className="h-9 flex-1 border-[#E7E7EA] font-sans text-[13px] font-medium text-[#3A3C42] aria-pressed:bg-[#E6F2F0] aria-pressed:font-semibold aria-pressed:text-[#0B4F4A]"
            >
              Sans
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[12px] font-semibold tracking-[0.06em] text-[#5E6066] uppercase">
            Theme
          </span>
          <ToggleGroup
            aria-label="Theme"
            value={[settings.theme]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "light" || next === "sepia" || next === "dark") {
                onChange({ theme: next as ReaderTheme });
              }
            }}
            className="flex gap-3 overflow-visible rounded-none border-0 bg-transparent p-0"
          >
            {THEME_OPTIONS.map((option) => (
              <ToggleGroupItem
                key={option.value}
                value={option.value}
                aria-label={option.label}
                title={option.label}
                style={{
                  backgroundColor: option.bg,
                  borderColor: option.border,
                }}
                className="h-8 w-8 rounded-full border border-solid p-0 shadow-none first:border-l aria-pressed:ring-2 aria-pressed:ring-[#0F766E] aria-pressed:ring-offset-2 aria-pressed:ring-offset-white"
              />
            ))}
          </ToggleGroup>
        </div>

        <div className="flex justify-end pt-0.5">
          <button
            type="button"
            onClick={onReset}
            className="cursor-pointer rounded border-0 bg-transparent p-0 text-[13px] font-medium text-[#0F766E] hover:text-[#0B5A54] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
          >
            Reset
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
