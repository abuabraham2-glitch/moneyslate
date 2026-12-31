import * as React from "react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverAnchor } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { normalizeVendorName, filterVendorNames } from "@/lib/vendor-names";

/**
 * Vendor picker for the expense form. Unlike EntityCombobox, this holds plain
 * text: whatever is in the box is kept, even when it is not in the list.
 */
export function VendorNameCombobox({
  value, onType, onPick, names, placeholder,
}: {
  value: string;
  /** The user typed. Called on every keystroke with the raw text. */
  onType: (text: string) => void;
  /** The user chose a name from the list. */
  onPick: (name: string) => void;
  names: string[];
  placeholder?: string;
}) {
  const [open, setOpen] = React.useState(false);
  // False = just looking (full list, nothing highlighted). True = filtering by typed text.
  const [filtering, setFiltering] = React.useState(false);
  // -1 = nothing highlighted, so Enter and Tab leave the text alone.
  const [highlight, setHighlight] = React.useState(-1);
  const [width, setWidth] = React.useState<number>();
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  // True once the user has typed during this focus session.
  const dirtyRef = React.useRef(false);

  React.useEffect(() => {
    if (open && anchorRef.current) setWidth(anchorRef.current.offsetWidth);
  }, [open]);

  const text = value.trim();
  const isFiltering = filtering && text !== "";
  const matches = isFiltering ? filterVendorNames(names, text) : names;
  const exact = names.find((n) => normalizeVendorName(n) === normalizeVendorName(text));
  // The last row, "Keep ... as typed", is offered only for text that is not already a listed name.
  const showKeep = isFiltering && !exact;
  const rowCount = matches.length + (showKeep ? 1 : 0);

  const pick = (name: string) => {
    dirtyRef.current = false;
    setFiltering(false);
    setHighlight(-1);
    setOpen(false);
    onPick(name);
  };

  const keepTyped = () => {
    dirtyRef.current = false;
    setHighlight(-1);
    setOpen(false);
  };

  const chooseRow = (i: number) => {
    if (i < matches.length) pick(matches[i]);
    else keepTyped();
  };

  const moveTo = (i: number) => {
    setHighlight(i);
    requestAnimationFrame(() => {
      listRef.current?.querySelector(`[data-row="${i}"]`)?.scrollIntoView({ block: "nearest" });
    });
  };

  const rowClass = (i: number) => cn(
    "w-full text-left px-3 py-2 text-sm",
    i === highlight ? "bg-accent text-accent-foreground" : "hover:bg-accent/20",
  );

  return (
    <Popover open={open} modal={false} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={anchorRef}>
          <Input
            value={value}
            autoComplete="off"
            placeholder={placeholder}
            onChange={(e) => {
              dirtyRef.current = true;
              setFiltering(true);
              setHighlight(e.target.value.trim() ? 0 : -1);
              setOpen(true);
              onType(e.target.value);
            }}
            onFocus={(e) => {
              dirtyRef.current = false;
              setFiltering(false);
              setHighlight(-1);
              setOpen(true);
              const el = e.currentTarget;
              requestAnimationFrame(() => { if (!dirtyRef.current) el.select(); });
            }}
            onClick={() => { if (!open) setOpen(true); }}
            onBlur={() => {
              // True no-op unless the user typed.
              if (!dirtyRef.current) { return; }
              dirtyRef.current = false;
              // "wix" becomes the listed "Wix". Any other text stays exactly as typed.
              if (exact) pick(exact);
              else setOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (!open) setOpen(true);
                if (rowCount) moveTo(Math.min(highlight + 1, rowCount - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (rowCount) moveTo(Math.max(highlight - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (open && highlight >= 0 && highlight < rowCount) chooseRow(highlight);
              } else if (e.key === "Tab") {
                // Take the highlighted row, then let Tab move to the next field.
                if (open && highlight >= 0 && highlight < rowCount) chooseRow(highlight);
                else setOpen(false);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        side="bottom" align="start" sideOffset={4}
        style={width ? { width } : undefined}
        className="p-0 z-[100]"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        // The box itself belongs to the list. Without this, the first click opens the list and closes it again.
        onInteractOutside={(e) => { if (anchorRef.current?.contains(e.target as Node)) e.preventDefault(); }}
        onWheelCapture={(e) => e.stopPropagation()}
      >
        <div ref={listRef} className="max-h-72 overflow-y-auto py-1">
          {rowCount === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">No vendors yet</div>}
          {matches.map((name, i) => (
            <button
              key={name}
              type="button"
              tabIndex={-1}
              data-row={i}
              onMouseDown={(e) => { e.preventDefault(); pick(name); }}
              // Hovering must not arm Tab/Enter while the user is only looking.
              onMouseMove={() => { if (isFiltering && highlight !== i) setHighlight(i); }}
              className={rowClass(i)}
            >
              {name}
            </button>
          ))}
          {showKeep && (
            <button
              type="button"
              tabIndex={-1}
              data-row={matches.length}
              onMouseDown={(e) => { e.preventDefault(); keepTyped(); }}
              onMouseMove={() => { if (highlight !== matches.length) setHighlight(matches.length); }}
              className={cn(rowClass(matches.length), matches.length > 0 && "border-t border-border")}
            >
              Keep “{text}” as typed
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
