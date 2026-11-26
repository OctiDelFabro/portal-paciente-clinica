package doctors

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNameReadsFullName(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/doctors/doc-001" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"id":"doc-001","fullName":"Julián Acosta"}`))
	}))
	defer srv.Close()

	name, err := NewHTTP(srv.URL).Name(context.Background(), "doc-001")
	if err != nil || name != "Julián Acosta" {
		t.Fatalf("name = %q, err = %v", name, err)
	}
}

func TestNameFailsOnUnknownDoctor(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	}))
	defer srv.Close()

	if _, err := NewHTTP(srv.URL).Name(context.Background(), "nope"); err == nil {
		t.Fatalf("expected an error for an unknown doctor")
	}
}
