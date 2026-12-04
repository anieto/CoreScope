package main

import (
	"net"
	"net/http"
	"net/url"
	"strings"
)

// EmbedConfig lists the sites allowed to frame this analyzer, for the Live
// Map embed (docs/live-map-embed.md). OPT-IN: nil or an empty list sends no
// framing header and leaves the embed's postMessage interface silent, so an
// instance that does not set it behaves as before.
type EmbedConfig struct {
	// Exact origins ("https://example.org"), no path, query or wildcard.
	// https is required; http is accepted only for localhost, 127.0.0.1 and
	// [::1], for local testing.
	AllowedParentOrigins []string `json:"allowedParentOrigins,omitempty"`
}

// EmbedClientConfig is /api/config/client "embed"; present only when at
// least one valid parent origin is configured.
type EmbedClientConfig struct {
	ParentOrigins []string `json:"parentOrigins"`
}

// normalizeEmbedOrigin returns the canonical form of one configured origin
// ("scheme://host[:port]", lower case, default port dropped), or "" when it
// is not an exact origin this feature accepts.
func normalizeEmbedOrigin(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" || strings.ContainsAny(s, "*\\ \t\r\n;,'\"") {
		return ""
	}
	u, err := url.Parse(s)
	if err != nil || u.Opaque != "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery {
		return ""
	}
	if u.Path != "" && u.Path != "/" {
		return ""
	}
	scheme := strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Hostname())
	if host == "" || strings.HasSuffix(host, ".") {
		return ""
	}
	port := u.Port()
	if u.Host != "" && strings.HasSuffix(u.Host, ":") {
		return ""
	}
	switch scheme {
	case "https":
		if port == "443" {
			port = ""
		}
	case "http":
		if !isLoopbackHost(host) {
			return ""
		}
		if port == "80" {
			port = ""
		}
	default:
		return ""
	}
	if port != "" {
		for _, c := range port {
			if c < '0' || c > '9' {
				return ""
			}
		}
	}
	h := host
	if strings.Contains(host, ":") { // IPv6 literal
		h = "[" + host + "]"
	}
	if port != "" {
		h += ":" + port
	}
	return scheme + "://" + h
}

func isLoopbackHost(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// embedOrigins returns the valid configured parent origins, de-duplicated in
// configured order, and the entries that were rejected.
func (c *EmbedConfig) embedOrigins() (valid, rejected []string) {
	if c == nil {
		return nil, nil
	}
	seen := map[string]bool{}
	for _, raw := range c.AllowedParentOrigins {
		o := normalizeEmbedOrigin(raw)
		if o == "" {
			rejected = append(rejected, raw)
			continue
		}
		if !seen[o] {
			seen[o] = true
			valid = append(valid, o)
		}
	}
	return valid, rejected
}

// EmbedParentOrigins is the valid configured parent origins (nil when none).
func (c *Config) EmbedParentOrigins() []string {
	v, _ := c.Embed.embedOrigins()
	return v
}

func (c *Config) embedClientConfig() *EmbedClientConfig {
	v := c.EmbedParentOrigins()
	if len(v) == 0 {
		return nil
	}
	return &EmbedClientConfig{ParentOrigins: v}
}

// frameAncestorsPolicy is the Content-Security-Policy value that lets the
// analyzer itself and the configured origins frame its pages, or "" when no
// origin is configured (no header, the default).
func frameAncestorsPolicy(origins []string) string {
	if len(origins) == 0 {
		return ""
	}
	return "frame-ancestors 'self' " + strings.Join(origins, " ")
}

// withFrameAncestors sets the frame-ancestors policy on every static
// response. The fragment (#/live?embed=1) never reaches the server, so the
// policy covers the whole UI, which also keeps other sites from framing it.
func withFrameAncestors(origins []string, next http.Handler) http.Handler {
	policy := frameAncestorsPolicy(origins)
	if policy == "" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", policy)
		next.ServeHTTP(w, r)
	})
}
