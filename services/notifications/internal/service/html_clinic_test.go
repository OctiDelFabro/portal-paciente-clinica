package service

import (
	"strings"
	"testing"
)

func TestConfirmationShowsProfessionalAndClinicTime(t *testing.T) {
	html := RenderHTML("operation-confirmed.v1", map[string]string{
		"operationName": "Turno médico",
		"reference":     "t-1",
		"scheduledAt":   "2026-12-04T00:00:00Z",
		"doctorName":    "Julián Acosta",
	})
	if !strings.Contains(html, "Profesional") || !strings.Contains(html, "Julián Acosta") {
		t.Fatalf("professional row missing")
	}
	// 00:00 UTC is 21:00 the previous day in Argentina (UTC-3).
	if !strings.Contains(html, "03/12/2026 21:00") {
		t.Fatalf("time not shown in clinic time")
	}
	if strings.Contains(html, "+00:00") || strings.Contains(html, "-03:00") {
		t.Fatalf("UTC offset leaked into the mail")
	}
}

func TestConfirmationWithoutDoctorNameOmitsRow(t *testing.T) {
	html := RenderHTML("operation-confirmed.v1", map[string]string{
		"operationName": "Turno médico",
		"reference":     "t-1",
		"scheduledAt":   "2026-12-04T00:00:00Z",
	})
	if strings.Contains(html, "Profesional") {
		t.Fatalf("empty professional row should not be rendered")
	}
}
