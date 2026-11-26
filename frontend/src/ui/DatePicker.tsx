import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const MIN_YEAR = 1900;

type Props = {
  id: string;
  value: string; // YYYY-MM-DD or ''
  onChange: (value: string) => void;
  max?: string; // YYYY-MM-DD, defaults to today
  min?: string; // YYYY-MM-DD, defaults to 1900-01-01
  placeholder?: string;
  /** Which edge of the field the calendar hangs from. Use 'end' for fields on the right side of a row. */
  align?: 'start' | 'end';
  /** Marks the trigger as invalid (red border), for use with a field error message. */
  invalid?: boolean;
};

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function toIso(y: number, m: number, d: number) {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

function parseIso(v: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]) - 1, d: Number(match[3]) };
}

function todayIso() {
  const t = new Date();
  return toIso(t.getFullYear(), t.getMonth(), t.getDate());
}

function formatDisplay(v: string) {
  const p = parseIso(v);
  return p ? `${pad(p.d)}/${pad(p.m + 1)}/${p.y}` : '';
}

export function DatePicker({
  id,
  value,
  onChange,
  max,
  min = `${MIN_YEAR}-01-01`,
  placeholder = 'dd/mm/aaaa',
  align = 'start',
  invalid = false,
}: Props) {
  const maxIso = max ?? todayIso();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'days' | 'months' | 'years'>('days');
  const initial = parseIso(value) ?? parseIso(maxIso)!;
  const [viewYear, setViewYear] = useState(initial.y);
  const [viewMonth, setViewMonth] = useState(initial.m);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // The calendar is portaled to <body> so parent overflow (dialogs, panels) can't clip it.
  // It sits below the field, or above it when there isn't room.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const r = trigger.getBoundingClientRect();
      const popW = popRef.current?.offsetWidth ?? 292;
      const popH = popRef.current?.offsetHeight ?? 340;
      const margin = 8;
      let left = align === 'end' ? r.right - popW : r.left;
      left = Math.max(margin, Math.min(left, window.innerWidth - popW - margin));
      const below = r.bottom + 6;
      const above = r.top - popH - 6;
      const top = below + popH > window.innerHeight - margin && above >= margin ? above : below;
      setPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, view, align]);

  // Close on outside click and Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || popRef.current?.contains(target)) return;
      close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function openPicker() {
    const p = parseIso(value) ?? parseIso(maxIso)!;
    setViewYear(p.y);
    setViewMonth(p.m);
    setView('days');
    setOpen(true);
  }

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }

  function select(iso: string) {
    onChange(iso);
    close(true);
  }

  function shiftMonth(delta: number) {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  }

  const maxParts = parseIso(maxIso)!;
  const minParts = parseIso(min)!;
  const firstWeekday = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const today = todayIso();
  const selected = value;

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const prevDisabled = viewYear < minParts.y || (viewYear === minParts.y && viewMonth <= minParts.m);
  const nextDisabled = viewYear > maxParts.y || (viewYear === maxParts.y && viewMonth >= maxParts.m);

  const years: number[] = [];
  for (let y = maxParts.y; y >= minParts.y; y--) years.push(y);

  return (
    <div className="datepicker" ref={rootRef}>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        className="datepicker__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? close(false) : openPicker())}
      >
        <span className={value ? '' : 'datepicker__placeholder'}>{value ? formatDisplay(value) : placeholder}</span>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>

      {open ? createPortal(
        <div
          ref={popRef}
          className="datepicker__pop"
          style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
          role="dialog"
          aria-label="Elegir fecha"
        >
          <div className="datepicker__head">
            <button
              type="button"
              className="datepicker__nav"
              aria-label="Mes anterior"
              disabled={view !== 'days' || prevDisabled}
              onClick={() => shiftMonth(-1)}
            >
              ‹
            </button>
            <div className="datepicker__titles">
              <button
                type="button"
                className={`datepicker__title${view === 'months' ? ' is-active' : ''}`}
                aria-expanded={view === 'months'}
                onClick={() => setView(view === 'months' ? 'days' : 'months')}
              >
                {MONTHS[viewMonth]}
              </button>
              <button
                type="button"
                className={`datepicker__title${view === 'years' ? ' is-active' : ''}`}
                aria-expanded={view === 'years'}
                onClick={() => setView(view === 'years' ? 'days' : 'years')}
              >
                {viewYear}
              </button>
            </div>
            <button
              type="button"
              className="datepicker__nav"
              aria-label="Mes siguiente"
              disabled={view !== 'days' || nextDisabled}
              onClick={() => shiftMonth(1)}
            >
              ›
            </button>
          </div>

          {view === 'days' ? (
            <>
              <div className="datepicker__grid datepicker__weekdays" aria-hidden="true">
                {WEEKDAYS.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>
              <div className="datepicker__grid" role="grid">
                {cells.map((d, i) => {
                  if (d === null) return <span key={`b${i}`} />;
                  const iso = toIso(viewYear, viewMonth, d);
                  const disabled = iso > maxIso || iso < min;
                  const isSelected = iso === selected;
                  const isToday = iso === today;
                  return (
                    <button
                      key={iso}
                      type="button"
                      role="gridcell"
                      aria-selected={isSelected}
                      aria-current={isToday ? 'date' : undefined}
                      disabled={disabled}
                      className={`datepicker__day${isSelected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
                      onClick={() => select(iso)}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </>
          ) : view === 'months' ? (
            <div className="datepicker__monthgrid">
              {MONTHS.map((m, i) => (
                <button
                  key={m}
                  type="button"
                  className={`datepicker__month${i === viewMonth ? ' is-selected' : ''}`}
                  onClick={() => {
                    setViewMonth(i);
                    setView('days');
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          ) : (
            <div className="datepicker__yearlist">
              {years.map((y) => (
                <button
                  key={y}
                  type="button"
                  className={`datepicker__year${y === viewYear ? ' is-selected' : ''}`}
                  onClick={() => {
                    setViewYear(y);
                    setView('days');
                  }}
                >
                  {y}
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
