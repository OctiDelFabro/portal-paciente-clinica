import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export type SelectOption = { value: string; label: string };

/**
 * Custom dropdown in the app's style, used instead of the browser's native <select>.
 * The list is portaled to <body> so dialogs and panels can't clip it.
 */
export function SelectMenu({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const current = options.find((o) => o.value === value)?.label ?? options[0]?.label ?? "";

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const listH = Math.min(options.length * 44 + 12, 280);
      const margin = 8;
      // Never narrower than 200px so labels don't wrap, and kept inside the viewport.
      const width = Math.max(r.width, 200);
      const left = Math.max(margin, Math.min(r.left, window.innerWidth - width - margin));
      const below = r.bottom + 4;
      const flipUp = below + listH > window.innerHeight - margin && r.top - listH - 4 >= margin;
      setPos({
        left,
        width,
        ...(flipUp ? { bottom: window.innerHeight - r.top + 4 } : { top: below }),
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        className="select-menu__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setPos(null);
          setOpen((o) => !o);
        }}
      >
        <span>{current}</span>
        <ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
      </button>
      {open
        ? createPortal(
            <ul
              ref={listRef}
              role="listbox"
              aria-labelledby={id}
              className="select-menu__list"
              style={{
                top: pos?.top ?? -9999,
                bottom: pos?.bottom,
                left: pos?.left ?? -9999,
                width: pos?.width,
              }}
            >
              {options.map((o) => {
                const selected = o.value === value;
                return (
                  <li key={o.value} role="option" aria-selected={selected}>
                    <button
                      type="button"
                      className={`select-menu__option${selected ? " is-selected" : ""}`}
                      onClick={() => {
                        onChange(o.value);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                    >
                      <span>{o.label}</span>
                      {selected ? <Check size={16} strokeWidth={2.5} aria-hidden="true" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}
