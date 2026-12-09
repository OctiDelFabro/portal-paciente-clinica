package service

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"portal-paciente-clinica/services/pacientes/internal/repository"
)

// managedStore agrega las operaciones que solo usan recepción y administración.
type managedStore struct{ *fakeStore }

func (m managedStore) ListPatients(context.Context, bool, int) ([]repository.Patient, error) {
	out := []repository.Patient{}
	for _, p := range m.byID {
		out = append(out, p)
	}
	return out, nil
}
func (m managedStore) SetVerification(_ context.Context, id string, enabled bool) error {
	p := m.byID[id]
	p.Enabled = enabled
	m.byID[id] = p
	return nil
}
func (m managedStore) SetResponsible(_ context.Context, id, responsible string) error {
	p := m.byID[id]
	p.ResponsibleID = responsible
	m.byID[id] = p
	return nil
}

func isValidation(err error) bool {
	var v *ValidationError
	return errors.As(err, &v)
}

func newManagedService(t *testing.T) (*Service, managedStore) {
	t.Helper()
	base := newFakeStore()
	s, _ := newTestService(t, base)
	st := managedStore{base}
	s.Store = st
	base.byID["adult"] = repository.Patient{ID: "adult", Role: "patient", Enabled: true, BirthDate: time.Date(1985, 3, 2, 0, 0, 0, 0, time.UTC)}
	base.byID["pending-adult"] = repository.Patient{ID: "pending-adult", Role: "patient", Enabled: false, BirthDate: time.Date(1985, 3, 2, 0, 0, 0, 0, time.UTC)}
	base.byID["minor"] = repository.Patient{ID: "minor", Role: "patient", Enabled: true, BirthDate: time.Date(2015, 6, 1, 0, 0, 0, 0, time.UTC)}
	base.byID["doc"] = repository.Patient{ID: "doc", Role: "doctor", Enabled: true}
	return s, st
}

func TestVerifyOnlyAppliesToPatients(t *testing.T) {
	s, st := newManagedService(t)
	ctx := context.Background()
	if err := s.Verify(ctx, "pending-adult", true); err != nil || !st.byID["pending-adult"].Enabled {
		t.Fatalf("patient must be verified: %v", err)
	}
	if err := s.Verify(ctx, "pending-adult", false); err != nil || st.byID["pending-adult"].Enabled {
		t.Fatalf("verification must be revocable: %v", err)
	}
	if err := s.Verify(ctx, "doc", true); !isValidation(err) {
		t.Fatalf("staff accounts cannot be verified, got %v", err)
	}
	if err := s.Verify(ctx, "missing", true); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}
	plain, _ := newTestService(t, st.fakeStore)
	if err := plain.Verify(ctx, "adult", true); !errors.Is(err, ErrManagementUnavailable) {
		t.Fatalf("store without management support must fail clearly, got %v", err)
	}
}

func TestSetResponsibleRules(t *testing.T) {
	s, st := newManagedService(t)
	ctx := context.Background()
	cases := []struct {
		name, child, guardian string
		wantValidation        bool
	}{
		{"adulto no puede tener responsable", "adult", "pending-adult", true},
		{"personal no es paciente", "doc", "adult", true},
		{"responsable sin verificar", "minor", "pending-adult", true},
		{"responsable menor de edad", "minor", "minor", true},
		{"responsable es el mismo menor", "minor", "minor", true},
		{"responsable que no es paciente", "minor", "doc", true},
	}
	for _, c := range cases {
		if err := s.SetResponsible(ctx, c.child, c.guardian); !isValidation(err) {
			t.Errorf("%s: want validation error, got %v", c.name, err)
		}
	}
	if err := s.SetResponsible(ctx, "minor", "missing"); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("unknown responsible: want ErrNotFound, got %v", err)
	}
	if err := s.SetResponsible(ctx, "minor", "adult"); err != nil || st.byID["minor"].ResponsibleID != "adult" {
		t.Fatalf("verified adult must be accepted: %v", err)
	}
	if err := s.SetResponsible(ctx, "minor", ""); err != nil || st.byID["minor"].ResponsibleID != "" {
		t.Fatalf("responsible must be removable: %v", err)
	}
}

func TestSetResponsibleRequiresKnownBirthDate(t *testing.T) {
	s, st := newManagedService(t)
	st.byID["nobirth"] = repository.Patient{ID: "nobirth", Role: "patient", Enabled: true}
	if err := s.SetResponsible(context.Background(), "nobirth", "adult"); !isValidation(err) {
		t.Fatalf("unknown birth date must be rejected, got %v", err)
	}
}

func TestAdultUsesClinicCivilDate(t *testing.T) {
	birth := time.Date(2008, 11, 11, 0, 0, 0, 0, time.UTC)
	before := time.Date(2026, 11, 11, 2, 59, 0, 0, time.UTC) // 23:59 del 10/11 en ART
	if adult(birth, before) {
		t.Fatal("still a minor until the clinic's local midnight")
	}
	if !adult(birth, before.Add(time.Minute)) {
		t.Fatal("must be adult at the clinic's local midnight")
	}
	if adult(time.Time{}, before) {
		t.Fatal("unknown birth date is never an adult")
	}
}

func TestPatientsListing(t *testing.T) {
	s, st := newManagedService(t)
	ctx := context.Background()
	list, err := s.Patients(ctx, false, 1)
	if err != nil || len(list) != len(st.byID) {
		t.Fatalf("want all patients, got %d %v", len(list), err)
	}
	if _, err := s.Patients(ctx, false, 1, strings.Repeat("a", 121)); !isValidation(err) {
		t.Fatalf("long search must be rejected, got %v", err)
	}
	plain, _ := newTestService(t, st.fakeStore)
	if _, err := plain.Patients(ctx, false, 1); !errors.Is(err, ErrManagementUnavailable) {
		t.Fatalf("want ErrManagementUnavailable, got %v", err)
	}
}

func TestCreatePatientValidatesAndStoresPending(t *testing.T) {
	s, st := newManagedService(t)
	ctx := context.Background()
	ok := PatientFields{Email: "Nuevo@Example.test", FullName: "  Ana Pérez ", DocumentNumber: " ab123456 ", BirthDate: "1990-05-20"}
	bad := map[string]PatientFields{
		"correo inválido":        {Email: "no-es-correo", FullName: "Ana", DocumentNumber: "12345678", BirthDate: "1990-05-20"},
		"nombre vacío":           {FullName: " ", DocumentNumber: "12345678", BirthDate: "1990-05-20"},
		"documento corto":        {FullName: "Ana", DocumentNumber: "123", BirthDate: "1990-05-20"},
		"nacimiento futuro":      {FullName: "Ana", DocumentNumber: "12345678", BirthDate: "2030-01-01"},
		"nacimiento ilegible":    {FullName: "Ana", DocumentNumber: "12345678", BirthDate: "ayer"},
		"nombre demasiado largo": {FullName: strings.Repeat("a", 121), DocumentNumber: "12345678", BirthDate: "1990-05-20"},
	}
	for name, in := range bad {
		if _, err := s.CreatePatient(ctx, in, "", false); !isValidation(err) {
			t.Errorf("%s: want validation error, got %v", name, err)
		}
	}
	if _, err := s.CreatePatient(ctx, PatientFields{FullName: "Ana", DocumentNumber: "12345678", BirthDate: "1990-05-20"}, "Clave-Segura-123", false); !isValidation(err) {
		t.Fatalf("portal access without email must be rejected, got %v", err)
	}
	p, err := s.CreatePatient(ctx, ok, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(p.ID, "pat-") || p.Enabled || p.Role != "patient" || p.PasswordHash != "" {
		t.Fatalf("new patient must be pending, without login: %+v", p)
	}
	if p.FullName != "Ana Pérez" || p.DocumentNumber != "AB123456" || p.Email != "nuevo@example.test" {
		t.Fatalf("fields must be normalized, got %+v", p)
	}
	if _, ok := st.byID[p.ID]; !ok {
		t.Fatal("patient was not stored")
	}
}

func TestUpdatePatientRejectsStaffAndInvalidFields(t *testing.T) {
	s, _ := newManagedService(t)
	ctx := context.Background()
	in := PatientFields{FullName: "Ana", DocumentNumber: "12345678", BirthDate: "1990-05-20"}
	if _, err := s.UpdatePatient(ctx, "doc", in); !errors.Is(err, ErrForbidden) {
		t.Fatalf("staff profiles are not edited as patients, got %v", err)
	}
	if _, err := s.UpdatePatient(ctx, "missing", in); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}
	in.DocumentNumber = "1"
	if _, err := s.UpdatePatient(ctx, "adult", in); !isValidation(err) {
		t.Fatalf("invalid document must be rejected, got %v", err)
	}
}
