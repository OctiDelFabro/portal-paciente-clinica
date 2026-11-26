import {
  CalendarClock,
  ClipboardList,
  FileHeart,
  LogOut,
  Search,
  Stethoscope,
  Users,
} from "lucide-react";
import { useState } from "react";
import type { Role } from "../api/types";
import { Modal } from "./Modal";

export type View =
  | "search"
  | "appointments"
  | "history"
  | "agenda"
  | "operations"
  | "admin-patients"
  | "admin-appointments"
  | "admin-doctors"
  | "notifications";

const ITEMS: Record<
  Role,
  { view: View; label: string; Icon: typeof Search }[]
> = {
  patient: [
    { view: "search", label: "Buscar médico", Icon: Search },
    { view: "appointments", label: "Mis turnos", Icon: CalendarClock },
    { view: "history", label: "Historia clínica", Icon: FileHeart },
    { view: "notifications", label: "Avisos", Icon: ClipboardList },
  ],
  doctor: [{ view: "agenda", label: "Mi agenda", Icon: ClipboardList }],
  admin: [
    { view: "admin-patients", label: "Pacientes", Icon: Users },
    { view: "admin-appointments", label: "Turnos", Icon: CalendarClock },
    { view: "admin-doctors", label: "Profesionales", Icon: Stethoscope },
  ],
  reception: [
    { view: "admin-patients", label: "Pacientes", Icon: Users },
    { view: "admin-appointments", label: "Turnos", Icon: CalendarClock },
  ],
};

interface RailProps {
  role: Role;
  current: View;
  fullName: string;
  onNavigate: (view: View) => void;
  onLogout: () => void;
}

export function Rail({
  role,
  current,
  fullName,
  onNavigate,
  onLogout,
}: RailProps) {
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  return (
    <aside className="rail">
      <div className="rail__brand">
        <span className="rail__mark" aria-hidden="true">
          AC
        </span>
        <span>
          <span className="rail__name">Arroyo Claro</span>
          <span className="rail__tagline">Portal del paciente</span>
        </span>
      </div>

      <nav aria-label="Secciones">
        <ul className="rail__nav">
          {ITEMS[role].map(({ view, label, Icon }) => (
            <li key={view}>
              <a
                href={`#/${view}`}
                className="rail__link"
                aria-current={current === view ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(view);
                }}
              >
                <Icon size={18} strokeWidth={2} aria-hidden="true" />
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="rail__session">
        <span className="label label--inverse">
          {
            {
              doctor: "Profesional",
              patient: "Paciente",
              admin: "Administración",
              reception: "Recepción",
            }[role]
          }
        </span>
        <span className="rail__user">{fullName}</span>
        <button type="button" className="rail__logout" onClick={() => setConfirmingLogout(true)}>
          <LogOut size={16} strokeWidth={2} aria-hidden="true" />
          Salir
        </button>
        {confirmingLogout ? (
          <Modal title="Cerrar sesión" onClose={() => setConfirmingLogout(false)} hideActions>
            <p>¿Seguro que querés salir del portal?</p>
            <div className="modal__actions">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmingLogout(false)}>
                Cancelar
              </button>
              <button type="button" className="btn btn--primary" onClick={onLogout}>
                Salir
              </button>
            </div>
          </Modal>
        ) : null}
      </div>
    </aside>
  );
}
