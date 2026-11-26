import { useEffect, useState, type FormEvent } from "react";
import { medicos } from "../../api/endpoints";
import { request } from "../../api/http";
import type { Doctor } from "../../api/types";
import { normalizeText } from "../../text";
import { Modal } from "../../ui/Modal";
import { Notice } from "../../ui/Notice";
import { RowMenu } from "../../ui/RowMenu";

/** Admin list of professionals: searchable table, edit each one in a modal. */
export function DoctorsAdministration() {
  const [query, setQuery] = useState(""),
    [doctors, setDoctors] = useState<Doctor[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [editing, setEditing] = useState<Doctor | null>(null),
    [revision, setRevision] = useState(0);

  // Load the whole list once and filter it here: the server's text search only matches whole
  // words, so partial names and accents wouldn't match.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    medicos
      .catalog({ q: "", specialty: "", acceptsMinors: false, sort: "name", page: 1, size: 50 })
      .then((r) => {
        if (alive) {
          setDoctors(r.items);
          setError("");
        }
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : "No pudimos cargar profesionales.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [revision]);

  const needle = normalizeText(query.trim());
  const visible = needle
    ? doctors.filter((d) => normalizeText(`${d.fullName} ${d.specialties.join(" ")}`).includes(needle))
    : doctors;

  return (
    <section>
      <form className="toolbar" role="search" onSubmit={(e) => e.preventDefault()}>
        <div className="field field--grow">
          <label htmlFor="doctor-admin-query">Buscar profesional por nombre o especialidad</label>
          <input
            id="doctor-admin-query"
            type="search"
            value={query}
            maxLength={120}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button className="btn btn--primary">Buscar</button>
      </form>
      {message ? <Notice tone="alert" title={message} /> : null}
      {error ? (
        <Notice tone="error" title="No pudimos cargar profesionales">
          {error}
        </Notice>
      ) : null}
      <div className="board">
        <table className="board__table">
          <thead>
            <tr>
              <th>Profesional</th>
              <th>Especialidades</th>
              <th>Atiende menores</th>
              <th>Estado</th>
              <th className="board__action">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((d) => (
              <tr key={d.doctorId}>
                <th scope="row">{d.fullName}</th>
                <td>{d.specialties.join(", ") || "—"}</td>
                <td>{d.acceptsMinors ? "Sí" : "No"}</td>
                <td>{d.active ? "Activo" : "Inactivo"}</td>
                <td className="board__action">
                  <RowMenu
                    label={`Acciones de ${d.fullName}`}
                    items={[{ label: "Editar datos", onSelect: () => setEditing(d) }]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!loading && visible.length === 0 && !error ? (
        <p className="field__hint">Sin resultados.</p>
      ) : null}
      {editing ? (
        <Modal title={`Editar datos de ${editing.fullName}`} onClose={() => setEditing(null)} hideActions wide>
          <DoctorForm
            key={editing.doctorId}
            doctor={editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              setMessage("Perfil actualizado; la búsqueda se sincroniza en segundos.");
              setRevision((n) => n + 1);
            }}
          />
        </Modal>
      ) : null}
    </section>
  );
}

function DoctorForm({
  doctor,
  onSaved,
  onClose,
}: {
  doctor: Doctor;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [fullName, setFullName] = useState(doctor.fullName),
    [specialties, setSpecialties] = useState(doctor.specialties.join(",")),
    [active, setActive] = useState(doctor.active),
    [acceptsMinors, setAcceptsMinors] = useState(doctor.acceptsMinors),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request("PUT", `/api/medicos/doctors/${encodeURIComponent(doctor.doctorId)}`, {
        fullName: fullName.trim(),
        specialties: specialties
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        active,
        acceptsMinors,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar el perfil.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form patient-form" onSubmit={save}>
      {error ? (
        <Notice tone="error" title="No pudimos guardar el perfil.">
          {error}
        </Notice>
      ) : null}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="doctor-edit-name">Nombre</label>
          <input id="doctor-edit-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="doctor-edit-specialties">Códigos de especialidad separados por coma</label>
          <input
            id="doctor-edit-specialties"
            value={specialties}
            onChange={(e) => setSpecialties(e.target.value)}
            required
          />
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Activo
      </label>
      <label className="check">
        <input type="checkbox" checked={acceptsMinors} onChange={(e) => setAcceptsMinors(e.target.checked)} />
        Atiende menores
      </label>
      <div className="screen-head__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          Cerrar
        </button>
        <button className="btn btn--primary" disabled={busy}>
          {busy ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </form>
  );
}
