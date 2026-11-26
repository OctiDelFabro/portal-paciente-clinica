import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { medicos } from "../../api/endpoints";
import type { Doctor, PatientProfile } from "../../api/types";
import type { Session } from "../../session";
import { BookingPanel } from "../booking/BookingPanel";
import { AppointmentsBoard } from "../appointments/AppointmentsBoard";
import { PatientSearch } from "../patients/PatientSearch";
import { Notice } from "../../ui/Notice";
import { Modal } from "../../ui/Modal";
import { isMinor } from "../../format";
import { normalizeText } from "../../text";

export function StaffAppointments({
  session,
  assignInModal = false,
  assignOpen = false,
  onAssignClose,
}: {
  session: Session;
  /** Show the assign-turn form in a modal opened by the parent (admin). */
  assignInModal?: boolean;
  assignOpen?: boolean;
  onAssignClose?: () => void;
}) {
  const [doctors, setDoctors] = useState<Doctor[]>([]),
    [doctorId, setDoctorId] = useState(""),
    [patient, setPatient] = useState<PatientProfile | null>(null),
    [revision, setRevision] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    medicos
      .catalog({
        q: "",
        specialty: "",
        acceptsMinors: false,
        sort: "name",
        page: 1,
        size: 50,
      })
      .then((r) => setDoctors(r.items))
      .catch((e) => setError(String(e)));
  }, []);
  const doctor = doctors.find((d) => d.doctorId === doctorId);
  const canBook =
    !!patient?.enabled &&
    !!doctor &&
    (!isMinor(patient.birthDate) || doctor.acceptsMinors);

  function closeAssign() {
    onAssignClose?.();
  }

  const assignForm = (
    <>
      {error ? (
        <Notice tone="error" title="No pudimos cargar profesionales">
          {error}
        </Notice>
      ) : null}
      <div className="form-grid">
        <DoctorPicker
          id="staff-doctor"
          label="Profesional de la agenda"
          doctors={doctors}
          value={doctor ?? null}
          onChange={(d) => setDoctorId(d?.doctorId ?? "")}
        />
        <PatientSearch
          id="staff-book-patient"
          label="Paciente para asignar turno"
          value={patient}
          onChange={(p) => setPatient(p)}
        />
      </div>
      {patient && !patient.enabled ? (
        <p role="status">
          Verificá y habilitá al paciente antes de asignar un turno.
        </p>
      ) : null}
      {patient &&
      doctor &&
      isMinor(patient.birthDate) &&
      !doctor.acceptsMinors ? (
        <p role="alert">
          Este profesional no atiende menores. Elegí otro profesional.
        </p>
      ) : null}
      <BookingPanel
        key={`${doctorId}:${patient?.patientId ?? ""}`}
        session={session}
        doctor={doctor ?? null}
        patientId={patient?.patientId}
        canBook={canBook}
        showHeader={false}
        onClose={closeAssign}
        onBooked={() => setRevision((n) => n + 1)}
      />
    </>
  );

  return (
    <section className="staff-appointments">
      {assignInModal ? (
        assignOpen ? (
          <Modal title="Asignar turno" onClose={closeAssign} closeLabel="Cerrar" wide>
            {assignForm}
          </Modal>
        ) : null
      ) : (
        <>
          <h2>Agendas y asignación de turnos</h2>
          {assignForm}
        </>
      )}
      <AppointmentsBoard
        key={`${doctorId}:${revision}`}
        session={session}
        staff
        filters={{ doctorId: doctorId || undefined }}
      />
    </section>
  );
}

/**
 * Same pattern as the patient picker: type to filter professionals live; once one is chosen,
 * a card shows them and the X returns to "all professionals".
 */
function DoctorPicker({
  id,
  label,
  doctors,
  value,
  onChange,
}: {
  id: string;
  label: string;
  doctors: Doctor[];
  value: Doctor | null;
  onChange: (d: Doctor | null) => void;
}) {
  const [query, setQuery] = useState(""),
    [open, setOpen] = useState(false),
    [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const q = normalizeText(query.trim());
  const options = doctors.filter((d) => !q || normalizeText(d.fullName).includes(q));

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

  if (value) {
    return (
      <div className="field">
        <span className="patient-pick__caption">{label}</span>
        <div className="patient-pick">
          <div className="patient-pick__info">
            <strong>{value.fullName}</strong>
            <span className="patient-search__meta">
              {value.acceptsMinors ? "Atiende menores" : "No atiende menores"}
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
        placeholder="Buscar por nombre"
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
              onMouseDown={(e) => e.preventDefault()}
            >
              {options.map((d) => (
                <li key={d.doctorId} role="option" aria-selected={false}>
                  <button
                    type="button"
                    className="patient-search__option"
                    onClick={() => {
                      setQuery("");
                      setOpen(false);
                      onChange(d);
                    }}
                  >
                    <span>{d.fullName}</span>
                    <span className="patient-search__meta">
                      {d.acceptsMinors ? "Atiende menores" : "No atiende menores"}
                    </span>
                  </button>
                </li>
              ))}
              {options.length === 0 ? (
                <li className="patient-search__empty">Sin resultados</li>
              ) : null}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}
