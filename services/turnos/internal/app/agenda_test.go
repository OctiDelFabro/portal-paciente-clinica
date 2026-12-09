package app

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"portal-paciente-clinica/services/turnos/internal/domain"
)

// agendaStore agrega al almacén en memoria la agenda guardada y los bloqueos,
// que en producción viven en doctor_agendas y agenda_blocks.
type agendaStore struct {
	*memStore
	agendas map[string]domain.Agenda
	blocks  []domain.Block
}

type agendaTx struct {
	memTx
	st *agendaStore
}

func (s *agendaStore) InTx(ctx context.Context, fn func(Tx) error) error {
	return s.memStore.InTx(ctx, func(tx Tx) error { return fn(agendaTx{tx.(memTx), s}) })
}
func (s *agendaStore) SavedAgenda(_ context.Context, id string) (domain.Agenda, error) {
	a, ok := s.agendas[id]
	if !ok {
		return a, ErrNotFound
	}
	return a, nil
}
func (s *agendaStore) Blocks(_ context.Context, id string, from, to time.Time) ([]domain.Block, error) {
	var out []domain.Block
	for _, b := range s.blocks {
		if b.DoctorID == id && b.StartAt.Before(to) && b.EndAt.After(from) {
			out = append(out, b)
		}
	}
	return out, nil
}
func (t agendaTx) SavedAgenda(ctx context.Context, id string) (domain.Agenda, error) {
	return t.st.SavedAgenda(ctx, id)
}
func (t agendaTx) SaveAgenda(_ context.Context, a domain.Agenda) error {
	t.st.agendas[a.DoctorID] = a
	return nil
}
func (t agendaTx) Blocks(ctx context.Context, id string, from, to time.Time) ([]domain.Block, error) {
	return t.st.Blocks(ctx, id, from, to)
}
func (t agendaTx) InsertBlock(_ context.Context, b domain.Block) error {
	t.st.blocks = append(t.st.blocks, b)
	return nil
}
func (t agendaTx) ReleaseBlock(_ context.Context, doctor, id string) error {
	for i, b := range t.st.blocks {
		if b.DoctorID == doctor && b.ID == id {
			t.st.blocks = append(t.st.blocks[:i], t.st.blocks[i+1:]...)
			return nil
		}
	}
	return ErrNotFound
}

func newAgendaService() (*Service, *agendaStore) {
	svc, mem := newService()
	st := &agendaStore{memStore: mem, agendas: map[string]domain.Agenda{}}
	svc.Store = st
	return svc, st
}

func TestBlockAgendaCancelsOverlappingAppointmentsAndRejectsNewOnes(t *testing.T) {
	svc, st := newAgendaService()
	ctx := context.Background()
	slot := fixedNow.Add(48 * time.Hour)
	booked, err := svc.Book(ctx, "p-1", "d-1", slot)
	if err != nil {
		t.Fatal(err)
	}
	block, err := svc.BlockAgenda(ctx, "d-1", slot.Add(-time.Hour), slot.Add(time.Hour), "  Congreso  ")
	if err != nil || block.Reason != "Congreso" {
		t.Fatalf("block failed: %v %+v", err, block)
	}
	got, _ := svc.Get(ctx, booked.ID)
	if got.Status != domain.StatusCancelled || got.CancelReason != "Congreso" {
		t.Fatalf("overlapping appointment must be cancelled with the block reason, got %+v", got)
	}
	last := st.outbox[len(st.outbox)-1]
	if last.RoutingKey != "turnos.cancelado.v1" {
		t.Fatalf("cancellation must publish an event, got %s", last.RoutingKey)
	}
	if _, err := svc.Book(ctx, "p-2", "d-1", slot); err == nil {
		t.Fatal("a blocked slot must not be bookable")
	}
	list, _ := svc.ListBlocks(ctx, "d-1")
	if len(list) != 1 {
		t.Fatalf("want one block, got %d", len(list))
	}
	if err := svc.ReleaseBlock(ctx, "d-1", block.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Book(ctx, "p-2", "d-1", slot); err != nil {
		t.Fatalf("slot must be bookable after the block is released: %v", err)
	}
	if err := svc.ReleaseBlock(ctx, "d-1", "missing"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want ErrNotFound for unknown block, got %v", err)
	}
}

func TestBlockAgendaValidatesInput(t *testing.T) {
	svc, _ := newAgendaService()
	ctx := context.Background()
	start := fixedNow.Add(48 * time.Hour)
	cases := map[string][3]any{
		"pasado":          {fixedNow.Add(-time.Hour), fixedNow.Add(time.Hour), ""},
		"fin antes":       {start, start.Add(-time.Minute), ""},
		"demasiado largo": {start, start.AddDate(2, 0, 0), ""},
		"motivo largo":    {start, start.Add(time.Hour), strings.Repeat("x", 201)},
		"salto de linea":  {start, start.Add(time.Hour), "a\nb"},
	}
	for name, c := range cases {
		if _, err := svc.BlockAgenda(ctx, "d-1", c[0].(time.Time), c[1].(time.Time), c[2].(string)); !errors.Is(err, domain.ErrInvalidAgenda) {
			t.Errorf("%s: want ErrInvalidAgenda, got %v", name, err)
		}
	}
	if _, err := svc.BlockAgenda(ctx, "nope", start, start.Add(time.Hour), ""); !errors.Is(err, ErrUnknownDoctor) {
		t.Fatalf("want ErrUnknownDoctor, got %v", err)
	}
	b, err := svc.BlockAgenda(ctx, "d-1", start, start.Add(time.Hour), "")
	if err != nil || b.Reason == "" {
		t.Fatalf("empty reason must get a default, got %v %q", err, b.Reason)
	}
}

func TestSetScheduleProtectsExistingAppointments(t *testing.T) {
	svc, _ := newAgendaService()
	ctx := context.Background()
	if _, err := svc.Book(ctx, "p-1", "d-1", fixedNow.Add(48*time.Hour)); err != nil {
		t.Fatal(err)
	}
	weekdays := []time.Weekday{time.Monday, time.Tuesday, time.Wednesday, time.Thursday, time.Friday}
	if err := svc.SetSchedule(ctx, "d-1", domain.Agenda{Duration: 0}); !errors.Is(err, domain.ErrInvalidAgenda) {
		t.Fatalf("want ErrInvalidAgenda, got %v", err)
	}
	onlyMonday := domain.Agenda{Duration: 30 * time.Minute, Schedule: domain.Schedule{Weekdays: []time.Weekday{time.Monday}, Open: 9 * time.Hour, Close: 11 * time.Hour}}
	if err := svc.SetSchedule(ctx, "d-1", onlyMonday); !errors.Is(err, domain.ErrAgendaConflict) {
		t.Fatalf("a schedule that leaves a booked appointment outside must be rejected, got %v", err)
	}
	if err := svc.SetSchedule(ctx, "nope", onlyMonday); !errors.Is(err, ErrUnknownDoctor) {
		t.Fatalf("want ErrUnknownDoctor, got %v", err)
	}
	ok := domain.Agenda{Duration: 15 * time.Minute, Schedule: domain.Schedule{Weekdays: weekdays, Open: 9 * time.Hour, Close: 11 * time.Hour}}
	if err := svc.SetSchedule(ctx, "d-1", ok); err != nil {
		t.Fatal(err)
	}
	got, err := svc.Schedule(ctx, "d-1")
	if err != nil || got.Duration != 15*time.Minute {
		t.Fatalf("saved agenda must be used, got %v %+v", err, got)
	}
}

func TestAuthorizeAgendaRules(t *testing.T) {
	svc, _ := newAgendaService()
	ctx := context.Background()
	cases := []struct {
		name         string
		role, caller string
		write        bool
		want         error
	}{
		{"médico escribe su agenda", "doctor", "d-1", true, nil},
		{"médico lee su agenda", "doctor", "d-1", false, nil},
		{"médico no escribe agenda ajena", "doctor", "d-9", true, ErrForbidden},
		{"recepción lee", "reception", "rec-1", false, nil},
		{"recepción no escribe", "reception", "rec-1", true, ErrForbidden},
		{"administración lee", "admin", "adm-1", false, nil},
		{"paciente no accede", "patient", "p-1", false, ErrForbidden},
		{"cuenta no habilitada", "doctor", "disabled-d1", true, domain.ErrPatientNotActive},
		{"cuenta desconocida", "doctor", "unknown-1", false, ErrUnknownPatient},
	}
	for _, c := range cases {
		if err := svc.AuthorizeAgenda(ctx, c.role, c.caller, "d-1", c.write); !errors.Is(err, c.want) && !(c.want == nil && err == nil) {
			t.Errorf("%s: want %v, got %v", c.name, c.want, err)
		}
	}
}

func TestDoctorSeesOnlyOwnAppointments(t *testing.T) {
	svc, _ := newService()
	ctx := context.Background()
	a, err := svc.Book(ctx, "p-1", "d-1", fixedNow.Add(48*time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if list, _ := svc.ListForDoctor(ctx, "d-1"); len(list) != 1 {
		t.Fatalf("want one appointment for the doctor, got %d", len(list))
	}
	if list, _ := svc.ListForDoctor(ctx, "d-2"); len(list) != 0 {
		t.Fatalf("another doctor must see none, got %d", len(list))
	}
	if _, err := svc.GetForDoctor(ctx, "d-2", a.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("appointments of other doctors must look absent, got %v", err)
	}
	if _, err := svc.CancelForDoctor(ctx, "d-2", a.ID, ""); !errors.Is(err, ErrNotFound) {
		t.Fatalf("a doctor cannot cancel another doctor's appointment, got %v", err)
	}
	if ok, _ := svc.HasRelationship(ctx, "d-1", "p-1"); !ok {
		t.Fatal("doctor with a booked appointment must have a relationship")
	}
	if ok, _ := svc.HasRelationship(ctx, "d-2", "p-1"); ok {
		t.Fatal("doctor without appointments must not have a relationship")
	}
	c, err := svc.CancelForDoctor(ctx, "d-1", a.ID, "")
	if err != nil || c.Status != domain.StatusCancelled {
		t.Fatalf("own appointment must be cancellable: %v", err)
	}
	if ok, _ := svc.HasRelationship(ctx, "d-1", "p-1"); ok {
		t.Fatal("a cancelled appointment gives no relationship")
	}
}

func TestListAppointmentsByRole(t *testing.T) {
	svc, _ := newService()
	ctx := context.Background()
	if _, err := svc.Book(ctx, "p-1", "d-1", fixedNow.Add(48*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if list, more, err := svc.ListAppointments(ctx, "patient", "p-1", 1); err != nil || len(list) != 1 || more {
		t.Fatalf("patient page: %v %d %v", err, len(list), more)
	}
	if list, _, _ := svc.ListAppointments(ctx, "doctor", "d-1", 1); len(list) != 1 {
		t.Fatalf("doctor page must list the doctor's appointments, got %d", len(list))
	}
	if list, _, _ := svc.ListAppointments(ctx, "patient", "p-2", 1); len(list) != 0 {
		t.Fatalf("another patient must see none, got %d", len(list))
	}
}
