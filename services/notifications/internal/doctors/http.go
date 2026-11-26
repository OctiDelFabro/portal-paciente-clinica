// Package doctors resolves a professional's display name from Medicos (public GET /doctors/{id}).
package doctors

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// HTTP looks up doctor names. It is best-effort: callers send the notice without the
// professional's name when this fails, so a Medicos outage never blocks a notification.
type HTTP struct {
	Base string
	HTTP *http.Client
}

// NewHTTP returns a client with a short timeout, since the lookup sits on the event path.
func NewHTTP(base string) HTTP {
	return HTTP{Base: base, HTTP: &http.Client{Timeout: 400 * time.Millisecond}}
}

// Name returns the professional's full name, or an error if it can't be read.
func (h HTTP) Name(ctx context.Context, id string) (string, error) {
	if h.Base == "" || id == "" {
		return "", fmt.Errorf("doctor lookup not configured")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		strings.TrimRight(h.Base, "/")+"/doctors/"+url.PathEscape(id), nil)
	if err != nil {
		return "", err
	}
	resp, err := h.HTTP.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("medicos answered %d", resp.StatusCode)
	}
	var doctor struct {
		FullName string `json:"fullName"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&doctor); err != nil {
		return "", err
	}
	return strings.TrimSpace(doctor.FullName), nil
}
