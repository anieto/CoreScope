package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestNormalizeEmbedOrigin(t *testing.T) {
	cases := map[string]string{
		"https://meshtexas.org":           "https://meshtexas.org",
		"https://MeshTexas.org/":          "https://meshtexas.org",
		" https://new.meshtexas.org ":     "https://new.meshtexas.org",
		"https://meshtexas.org:443":       "https://meshtexas.org",
		"https://meshtexas.org:8443":      "https://meshtexas.org:8443",
		"http://localhost:8099":           "http://localhost:8099",
		"http://127.0.0.1:8099":           "http://127.0.0.1:8099",
		"http://[::1]:8099":               "http://[::1]:8099",
		"http://localhost":                "http://localhost",
		"http://meshtexas.org":            "", // http only for loopback
		"https://*.meshtexas.org":         "",
		"*":                               "",
		"https://meshtexas.org/embed":     "",
		"https://meshtexas.org?x=1":       "",
		"https://meshtexas.org#x":         "",
		"https://user@meshtexas.org":      "",
		"https://meshtexas.org.":          "",
		"https://meshtexas.org:":          "",
		"https://meshtexas.org https://x": "",
		"'self'":                          "",
		"meshtexas.org":                   "",
		"javascript:alert(1)":             "",
		"":                                "",
	}
	for in, want := range cases {
		if got := normalizeEmbedOrigin(in); got != want {
			t.Errorf("normalizeEmbedOrigin(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestEmbedOriginsDedupAndRejects(t *testing.T) {
	var nilCfg *EmbedConfig
	if v, r := nilCfg.embedOrigins(); v != nil || r != nil {
		t.Fatalf("nil config: got %v %v", v, r)
	}
	c := &EmbedConfig{AllowedParentOrigins: []string{
		"https://meshtexas.org", "https://MESHTEXAS.org/", "https://evil.example/*", "https://new.meshtexas.org",
	}}
	v, r := c.embedOrigins()
	if !reflect.DeepEqual(v, []string{"https://meshtexas.org", "https://new.meshtexas.org"}) {
		t.Fatalf("valid = %v", v)
	}
	if !reflect.DeepEqual(r, []string{"https://evil.example/*"}) {
		t.Fatalf("rejected = %v", r)
	}
}

func TestFrameAncestorsHeader(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) })

	// Not configured: no header, handler unchanged.
	rec := httptest.NewRecorder()
	withFrameAncestors(nil, ok).ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if h := rec.Header().Get("Content-Security-Policy"); h != "" {
		t.Fatalf("unexpected CSP without config: %q", h)
	}

	rec = httptest.NewRecorder()
	withFrameAncestors([]string{"https://meshtexas.org", "https://new.meshtexas.org"}, ok).
		ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	want := "frame-ancestors 'self' https://meshtexas.org https://new.meshtexas.org"
	if h := rec.Header().Get("Content-Security-Policy"); h != want {
		t.Fatalf("CSP = %q, want %q", h, want)
	}
}

// The policy reaches the real SPA handler's pages and its fallback route.
func TestFrameAncestorsOnSPAPages(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>__BUST__</html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	h := withFrameAncestors([]string{"https://meshtexas.org"}, spaHandler(dir, http.FileServer(http.Dir(dir)), ""))
	for _, p := range []string{"/", "/index.html", "/no-such-route"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", p, nil))
		if got := rec.Header().Get("Content-Security-Policy"); got != "frame-ancestors 'self' https://meshtexas.org" {
			t.Errorf("%s: CSP = %q", p, got)
		}
	}
}

func TestClientConfigEmbed(t *testing.T) {
	cfg := &Config{}
	if cfg.embedClientConfig() != nil {
		t.Fatal("embed present without config")
	}
	cfg.Embed = &EmbedConfig{AllowedParentOrigins: []string{"nope"}}
	if cfg.embedClientConfig() != nil {
		t.Fatal("embed present with only invalid origins")
	}
	cfg.Embed = &EmbedConfig{AllowedParentOrigins: []string{"https://meshtexas.org"}}
	b, err := json.Marshal(ClientConfigResponse{Embed: cfg.embedClientConfig()})
	if err != nil {
		t.Fatal(err)
	}
	var out struct {
		Embed struct {
			ParentOrigins []string `json:"parentOrigins"`
		} `json:"embed"`
	}
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(out.Embed.ParentOrigins, []string{"https://meshtexas.org"}) {
		t.Fatalf("client embed = %v", out.Embed.ParentOrigins)
	}
}

func TestLoadConfigEmbed(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "config.json"),
		[]byte(`{"embed":{"allowedParentOrigins":["https://meshtexas.org","http://localhost:8099"]}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg, err := LoadConfig(dir)
	if err != nil {
		t.Fatal(err)
	}
	if got := cfg.EmbedParentOrigins(); !reflect.DeepEqual(got, []string{"https://meshtexas.org", "http://localhost:8099"}) {
		t.Fatalf("EmbedParentOrigins = %v", got)
	}
}
