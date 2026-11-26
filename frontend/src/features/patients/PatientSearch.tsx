import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { pacientes } from "../../api/endpoints";
import type { PatientProfile } from "../../api/types";
import { isMinor } from "../../format";

function formatBirth(date: string) {
  return date ? date.split("-").reverse().join("/") : "sin fecha";
}

/**
 * One text field. Typing shows live results in a dropdown; picking one replaces the field
 * with a card showing the patient, and "Quitar" brings the field back.
 */
export function PatientSearch({
  id,
  label,
  value,
  onChange,
  minorOnly = false,
  adultOnly = false,
  refreshKey = 0,
}: {
  id: string;
  label: string;
  value: PatientProfile | null;
  onChange: (p: PatientProfile | null) => void;
  minorOnly?: boolean;
  adultOnly?: boolean;
  refreshKey?: number;
}) {
  const [query, setQuery] = useState(""),
    [options, setOptions] = useState<PatientProfile[]>([]),
    [open, setOpen] = useState(false),
    [more, setMore] = useState(false),
    [error, setError] = useState(""),
    [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // The results are portaled to <body> so dialogs (which clip overflow) can't cut them off.
  // They open below the field, or above it when there isn't room.
  useLayoutEffect(() => {
    if (!open || value) return;
    const place = () => {
      const r = inputRef.current?.getBoundingClientRect();
      if (!r) return;
      const listH = 264;
      const margin = 8;
      const below = r.bottom + 4;
      const flipUp = below + listH > window.innerHeight - margin && r.top - listH - 4 >= margin;
      setPos({
        left: r.left,
        width: r.width,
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
  }, [open, value]);

  useEffect(() => {
    if (!open || value) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      pacientes
        .patients(1, query.trim())
        .then((r) => {
          if (alive) {
            setOptions(
              r.patients.filter(
                (p) =>
                  (!minorOnly || isMinor(p.birthDate)) &&
                  (!adultOnly || (p.enabled && !isMinor(p.birthDate))),
              ),
            );
            setMore(!!r.nextPage);
            setError("");
          }
        })
        .catch((e) => {
          if (alive) setError(String(e));
        });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, open, value, minorOnly, adultOnly, refreshKey]);

  if (value) {
    return (
      <div className="field">
        <span className="patient-pick__caption">{label}</span>
        <div className="patient-pick">
          <div className="patient-pick__info">
            <strong>{value.fullName}</strong>
            <span className="patient-search__meta">
              DNI {value.documentNumber || "sin registrar"} · {formatBirth(value.birthDate)}
              {value.enabled ? "" : " · pendiente"}
            </span>
          </div>
          <button
            type="button"
            className="patient-pick__remove"
            aria-label={`Quitar a ${value.fullName}`}
            title="Quitar"
            onClick={() => {
              setQuery("");
              onChange(null);
            }}
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="field patient-search">
      <label htmlFor={id}>{label}</label>
      <input
        ref={inputRef}
        id={id}
        type="search"
        role="combobox"
        autoComplete="off"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        placeholder="Buscar por nombre o DNI"
        value={query}
        maxLength={120}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {open
        ? createPortal(
        <ul
          id={`${id}-list`}
          role="listbox"
          className="patient-search__list"
          style={{
            top: pos?.top ?? -9999,
            bottom: pos?.bottom,
            left: pos?.left ?? -9999,
            width: pos?.width,
          }}
          // Keep focus in the input so the list doesn't close before a click lands.
          onMouseDown={(e) => e.preventDefault()}
        >
          {options.map((p) => (
            <li key={p.patientId} role="option" aria-selected={false}>
              <button
                type="button"
                className="patient-search__option"
                onClick={() => {
                  setQuery("");
                  setOpen(false);
                  onChange(p);
                }}
              >
                <span>{p.fullName}</span>
                <span className="patient-search__meta">
                  DNI {p.documentNumber || "sin registrar"}
                  {p.enabled ? "" : " · pendiente"}
                </span>
              </button>
            </li>
          ))}
          {options.length === 0 && !error ? (
            <li className="patient-search__empty">Sin resultados</li>
          ) : null}
        </ul>,
        document.body,
          )
        : null}
      {more ? (
        <p className="field__hint">Se muestran los primeros 50 resultados. Refiná la búsqueda.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
