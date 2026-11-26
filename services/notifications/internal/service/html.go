package service

import (
	"fmt"
	"html"
	"strings"
	"time"
)

// Identidad visual del correo: replica la marca "AC" del frontend. Se dibuja
// con tablas y CSS en linea (sin imagenes remotas) para que los clientes de
// correo no bloqueen el logo.
const (
	brandName    = "Arroyo Claro"
	brandTagline = "Portal del paciente"
)

// clinicZone is the clinic's local time (Argentina, UTC-3, no DST).
var clinicZone = time.FixedZone("ART", -3*3600)

type mailTone struct {
	label  string // etiqueta de estado
	accent string // color de la barra y la etiqueta
	ink    string // color del texto sobre el acento
	intro  string
}

var tones = map[string]mailTone{
	"operation-confirmed.v1": {"CONFIRMADO", "#1f8a4c", "#ffffff", "Tu operación fue registrada correctamente."},
	"operation-cancelled.v1": {"CANCELADO", "#b42318", "#ffffff", "Lamentamos informarte que la operación fue cancelada."},
	"operation-reminder.v1":  {"RECORDATORIO", "#ffd400", "#3d3200", "Te recordamos que tenés una operación próxima."},
}

// RenderHTML devuelve la version HTML del correo. Todos los parametros se
// escapan: llegan de consumidores externos y no son de confianza.
func RenderHTML(templateID string, params map[string]string) string {
	t := findTemplate(templateID)
	if t == nil {
		return ""
	}
	tone, ok := tones[templateID]
	if !ok {
		tone = mailTone{"AVISO", "#ffd400", "#3d3200", ""}
	}
	subject, _ := Render(templateID, params)
	esc := html.EscapeString

	greeting := "Hola,"
	if n := params["recipientName"]; n != "" {
		greeting = "Hola " + esc(n) + ","
	}
	rows := [][2]string{{"Operación", params["operationName"]}}
	if v := params["doctorName"]; v != "" {
		rows = append(rows, [2]string{"Profesional", v})
	}
	rows = append(rows, [2]string{"Referencia", params["reference"]})
	if v := params["scheduledAt"]; v != "" {
		// Shown in clinic time without a UTC offset, so readers don't see "+00:00".
		if ts, err := time.Parse(time.RFC3339, v); err == nil {
			v = ts.In(clinicZone).Format("02/01/2006 15:04")
		}
		rows = append(rows, [2]string{"Fecha y hora", v})
	}
	if v := params["reason"]; v != "" {
		rows = append(rows, [2]string{"Motivo", v})
	}
	var details strings.Builder
	for _, r := range rows {
		fmt.Fprintf(&details, `<tr><td style="padding:10px 0;border-bottom:1px solid #dde0e4;color:#5f656c;font-size:13px;width:38%%">%s</td><td style="padding:10px 0;border-bottom:1px solid #dde0e4;color:#0b0d10;font-size:15px;font-weight:600">%s</td></tr>`, esc(r[0]), esc(r[1]))
	}

	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%[1]s</title></head>
<body style="margin:0;padding:0;background:#e6e8eb;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="background:#e6e8eb"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%%;background:#ffffff">
<tr><td style="background:#1c2127;padding:22px 28px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:44px;height:44px;border:2px solid #ffffff;color:#ffffff;font-family:'Arial Narrow',Arial,sans-serif;font-weight:700;font-size:22px;text-align:center;line-height:44px">AC</td>
<td style="padding-left:14px"><div style="color:#ffffff;font-size:20px;font-weight:700;letter-spacing:.5px">%[2]s</div><div style="color:#9aa0a6;font-size:12px;letter-spacing:1px;text-transform:uppercase">%[3]s</div></td>
</tr></table></td></tr>
<tr><td style="background:#ffd400;height:4px;line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:32px 28px 8px">
<span style="display:inline-block;background:%[4]s;color:%[5]s;font-size:11px;font-weight:700;letter-spacing:1.5px;padding:5px 10px">%[6]s</span>
<h1 style="margin:16px 0 8px;font-size:24px;line-height:1.25;color:#0b0d10">%[1]s</h1>
<p style="margin:0;font-size:15px;line-height:1.6;color:#464c53">%[7]s %[8]s</p>
</td></tr>
<tr><td style="padding:16px 28px 28px"><table role="presentation" width="100%%" cellpadding="0" cellspacing="0" style="border-top:2px solid #0b0d10">%[9]s</table></td></tr>
<tr><td style="background:#eef0f2;padding:18px 28px;color:#5f656c;font-size:12px;line-height:1.5">
Este es un aviso automático de %[2]s. Por favor no respondas a este correo.<br>Ante cualquier duda, comunicate con la recepción de la clínica.
</td></tr>
</table></td></tr></table></body></html>`,
		esc(subject), brandName, brandTagline, tone.accent, tone.ink, tone.label, greeting, esc(tone.intro), details.String())
}
