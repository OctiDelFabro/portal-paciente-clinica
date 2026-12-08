//go:build integration

package indexer

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"github.com/testcontainers/testcontainers-go/modules/rabbitmq"

	"portal-paciente-clinica/internal/platform/messaging"
	"portal-paciente-clinica/services/medicos/internal/app"
)

// failsOnce simulates a dependency that is down for the first delivery only.
type failsOnce struct{ calls, ok atomic.Int32 }

func (h *failsOnce) IndexDoctor(context.Context, string) error { return nil }

func (h *failsOnce) HandleBooking(context.Context, app.Booking) (bool, error) {
	if h.calls.Add(1) == 1 {
		return false, errors.New("search engine unavailable")
	}
	h.ok.Add(1)
	return false, nil
}

// A message coming back from a retry queue carries the queue name as routing
// key; it must still be handled as the original event instead of going to the DLQ.
func TestRetriedEventKeepsItsRoutingKey(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	rc, err := rabbitmq.Run(ctx, "rabbitmq:4.1-management")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = rc.Terminate(context.Background()) })
	url, _ := rc.AmqpURL(ctx)

	handler := &failsOnce{}
	go (&Consumer{URL: url, Handler: handler, Now: time.Now}).Run(ctx)

	conn, err := amqp.Dial(url)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	// The consumer declares the retry queues last, so this means the topology is ready.
	waitFor(t, "indexer topology", func() bool { _, err := depth(conn, Queue+".retry.120s"); return err == nil })
	ch, err := conn.Channel()
	if err != nil {
		t.Fatal(err)
	}
	publish(t, ch, messaging.RoutingBooked, `{"eventId":"e-r1","occurredAt":"2026-12-08T12:00:00Z","data":{"turnId":"t-1","doctorId":"doc-001","startAt":"2026-12-20T12:00:00Z","endAt":"2026-12-20T12:30:00Z","appointmentVersion":1}}`)

	waitFor(t, "event processed on retry", func() bool { return handler.ok.Load() == 1 })
	if n, err := depth(conn, DeadQueue); err != nil || n != 0 {
		t.Fatalf("dead letter queue has %d messages (err %v)", n, err)
	}
}
