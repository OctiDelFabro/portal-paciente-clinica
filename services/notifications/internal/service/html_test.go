package service

import (
	"strings"
	"testing"
)

func TestRenderHTMLEscapesAndBrands(t *testing.T) {
	out := RenderHTML("operation-cancelled.v1", map[string]string{
		"operationName": "Turno <b>x</b>", "reference": "T-1", "recipientName": "Ana", "reason": "Médico no disponible",
	})
	for _, want := range []string{"Arroyo Claro", ">AC<", "CANCELADO", "Hola Ana,", "Médico no disponible", "Turno &lt;b&gt;x&lt;/b&gt;"} {
		if !strings.Contains(out, want) {
			t.Errorf("falta %q", want)
		}
	}
	if strings.Contains(out, "<b>x</b>") {
		t.Error("parametro sin escapar")
	}
	if RenderHTML("nope", nil) != "" {
		t.Error("plantilla desconocida debe dar vacio")
	}
}
