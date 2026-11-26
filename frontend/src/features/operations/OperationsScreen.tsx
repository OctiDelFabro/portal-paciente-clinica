import { useEffect, useState, type FormEvent } from "react";
import { request } from "../../api/http";
import { medicos, pacientes } from "../../api/endpoints";
import type { Doctor, PatientProfile } from "../../api/types";
import type { Session } from "../../session";
import { Notice } from "../../ui/Notice";
import { PatientForm } from "./PatientForm";
import { Modal } from "../../ui/Modal";
import { RowMenu } from "../../ui/RowMenu";
import { StaffAppointments } from "./StaffAppointments";
import { PatientSearch } from "../patients/PatientSearch";

export type AdminSection = "pacientes" | "turnos" | "profesionales";

const SECTION_TITLES: Record<AdminSection, string> = {
  pacientes: "Gestión de pacientes",
  turnos: "Turnos",
  profesionales: "Profesionales",
};

/** "all" is reception's single page; admins get one section per sidebar item. */
export function OperationsScreen({
  session,
  section = "all",
}: {
  session: Session;
  section?: AdminSection | "all";
}) {
  const [revision, setRevision] = useState(0);
  const [patients, setPatients] = useState<PatientProfile[]>([]),
    [page, setPage] = useState(1),
    [next, setNext] = useState(0),
    [query, setQuery] = useState(""),
    [draft, setDraft] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState<PatientProfile | null>(null),
    [child, setChild] = useState<PatientProfile | null>(null),
    [adult, setAdult] = useState<PatientProfile | null>(null);
  const [creating, setCreating] = useState(false),
    [linking, setLinking] = useState(false);
  const isAdmin = session.role === "admin";
  const showTab = (t: AdminSection) => section === "all" || section === t;
  async function load() {
    try {
      const r = await pacientes.patients(page, query);
      setPatients(r.patients);
      setNext(r.nextPage);
      setRevision((n) => n + 1);
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "No pudimos consultar pacientes.",
      );
    }
  }
  useEffect(() => {
    void load();
  }, [page, query]);
  async function verify(p: PatientProfile) {
    setBusy(true);
    setMessage("");
    try {
      await request(
        "PATCH",
        `/api/pacientes/patients/${encodeURIComponent(p.patientId)}/verification`,
        { enabled: !p.enabled },
      );
      await load();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "No pudimos verificar los datos.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function link(e: FormEvent) {
    e.preventDefault();
    if (!child) return;
    setBusy(true);
    setMessage("");
    try {
      await request(
        "PATCH",
        `/api/pacientes/patients/${encodeURIComponent(child.patientId)}/responsible`,
        { responsiblePatientId: adult?.patientId ?? "" },
      );
      setMessage(
        adult ? "Vínculo verificado actualizado." : "Vínculo retirado.",
      );
      setLinking(false);
      await load();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "No pudimos registrar el vínculo.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="single">
      <header className="screen-head screen-head--row">
        <div>
          <h1 className="screen-title">
            {section === "all" ? "Gestión de pacientes" : SECTION_TITLES[section]}
          </h1>
          {showTab("pacientes") ? (
            <p className="screen-lede">
              Verificá los datos antes de habilitar una cuenta. Los vínculos se
              registran después de comprobar la documentación.
            </p>
          ) : null}
        </div>
        {showTab("pacientes") ? (
          <div className="screen-head__actions">
            <button type="button" className="btn btn--secondary" onClick={() => setLinking(true)}>
              Vincular responsable
            </button>
            <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
              Registrar paciente
            </button>
          </div>
        ) : null}
      </header>
      {message ? <Notice tone="alert" title={message} /> : null}
      {showTab("pacientes") ? (
        <>
      <form
        className="toolbar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setQuery(draft.trim());
        }}
      >
        <div className="field field--grow">
          <label htmlFor="patient-management-query">
            Buscar pacientes por nombre, DNI o correo
          </label>
          <input
            id="patient-management-query"
            type="search"
            value={draft}
            maxLength={120}
            onChange={(e) => setDraft(e.target.value)}
          />
        </div>
        <button className="btn btn--primary">Buscar pacientes</button>
      </form>
      <div className="board">
        <table className="board__table">
          <thead>
            <tr>
              <th>Paciente</th>
              <th>DNI</th>
              <th>Nacimiento</th>
              <th>Correo</th>
              <th>Responsable</th>
              <th className="board__action">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {patients.map((p) => (
              <tr key={p.patientId}>
                <th scope="row">{p.fullName}</th>
                <td>{p.documentNumber || "Sin registrar"}</td>
                <td>
                  {p.birthDate
                    ? p.birthDate.split("-").reverse().join("/")
                    : "Sin registrar"}
                </td>
                <td>{p.email ?? "Sin correo"}</td>
                <td>{p.responsiblePatientId || "—"}</td>
                <td className="board__action">
                  <RowMenu
                    label={`Acciones de ${p.fullName}`}
                    items={[
                      {
                        label: p.enabled ? "Inhabilitar" : "Verificar y habilitar",
                        onSelect: () => void verify(p),
                        disabled: busy,
                      },
                      { label: "Editar datos", onSelect: () => setEditing(p) },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button
          className="btn btn--ghost"
          disabled={page === 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Anterior
        </button>
        <span>Página {page}</span>
        <button
          className="btn btn--ghost"
          disabled={!next}
          onClick={() => setPage(next)}
        >
          Siguiente
        </button>
      </div>
      {editing ? (
        <Modal
          title={`Editar datos de ${editing.fullName}`}
          onClose={() => setEditing(null)}
          hideActions
          wide
        >
          <PatientForm
            key={editing.patientId}
            patient={editing}
            embedded
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              void load();
            }}
          />
        </Modal>
      ) : null}
      {creating ? (
        <Modal title="Registrar paciente" onClose={() => setCreating(false)} hideActions wide>
          <PatientForm
            embedded
            onClose={() => setCreating(false)}
            onSaved={() => {
              setCreating(false);
              void load();
            }}
          />
        </Modal>
      ) : null}
      {linking ? (
      <Modal title="Vincular responsable" onClose={() => setLinking(false)} hideActions wide>
      <form className="form" onSubmit={link}>
        <div className="form-grid">
          <PatientSearch
            id="child-id"
            label="Menor"
            value={child}
            onChange={setChild}
            minorOnly
            refreshKey={revision}
          />
          <PatientSearch
            id="adult-id"
            label="Adulto responsable verificado"
            value={adult}
            onChange={setAdult}
            adultOnly
            refreshKey={revision}
          />
        </div>
        <p>
          Para retirar el vínculo, elegí al menor y dejá el adulto sin
          seleccionar.
        </p>
        <div className="screen-head__actions">
          <button type="button" className="btn btn--ghost" onClick={() => setLinking(false)}>
            Cerrar
          </button>
          <button className="btn btn--primary" disabled={busy || !child}>
            Registrar vínculo verificado
          </button>
        </div>
      </form>
      </Modal>
      ) : null}
        </>
      ) : null}
      {showTab("turnos") ? <StaffAppointments key={revision} session={session} /> : null}
      {isAdmin && showTab("profesionales") ? <DoctorAdministration /> : null}
    </section>
  );
}
function DoctorAdministration() {
  const [id, setId] = useState("");
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [specialties, setSpecialties] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    try {
      const d = await medicos.doctor(id);
      setDoctor(d);
      setSpecialties(d.specialties.join(","));
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!doctor) return;
    setBusy(true);
    try {
      await request("PUT", `/api/medicos/doctors/${encodeURIComponent(id)}`, {
        fullName: doctor.fullName,
        specialties: specialties
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        active: doctor.active,
        acceptsMinors: doctor.acceptsMinors,
      });
      setMessage("Perfil actualizado; la búsqueda se sincroniza en segundos.");
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <h2>Administrar profesionales</h2>
      <div className="field">
        <label htmlFor="doctor-admin-id">Identificador del profesional</label>
        <input
          id="doctor-admin-id"
          value={id}
          placeholder="Ej.: doc-001"
          onChange={(e) => {
            setId(e.target.value);
            setDoctor(null);
          }}
        />
      </div>
      <button
        className="btn btn--secondary"
        disabled={!id.trim()}
        onClick={() => void load()}
      >
        Consultar perfil
      </button>
      {message ? <Notice tone="alert" title={message} /> : null}
      {doctor ? (
        <form className="form" onSubmit={save}>
          <div className="field">
            <label htmlFor="doctor-admin-name">Nombre</label>
            <input
              id="doctor-admin-name"
              value={doctor.fullName}
              onChange={(e) =>
                setDoctor({ ...doctor, fullName: e.target.value })
              }
              required
            />
          </div>
          <div className="field">
            <label htmlFor="doctor-admin-specialties">
              Códigos de especialidad separados por coma
            </label>
            <input
              id="doctor-admin-specialties"
              value={specialties}
              onChange={(e) => setSpecialties(e.target.value)}
              required
            />
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={doctor.active}
              onChange={(e) =>
                setDoctor({ ...doctor, active: e.target.checked })
              }
            />
            Activo
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={doctor.acceptsMinors}
              onChange={(e) =>
                setDoctor({ ...doctor, acceptsMinors: e.target.checked })
              }
            />
            Atiende menores
          </label>
          <button className="btn btn--primary" disabled={busy}>
            Guardar perfil
          </button>
        </form>
      ) : null}
      <button
        className="btn btn--ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await request("POST", "/api/medicos/admin/reindex");
            setMessage("Índice reconstruido.");
          } catch (e) {
            setMessage(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Reconstruir búsqueda
      </button>
    </div>
  );
}
