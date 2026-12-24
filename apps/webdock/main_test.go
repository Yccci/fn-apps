package main

import (
	"encoding/json"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"
)

func TestPolicy(t *testing.T) {
	for _, v := range []string{"127.0.0.1", "169.254.169.254", "10.0.0.1", "::1", "::ffff:127.0.0.1", "100.64.0.1", "192.0.2.1"} {
		if allowed(netip.MustParseAddr(v), nil) {
			t.Fatalf("allowed %s", v)
		}
	}
	if !allowed(netip.MustParseAddr("1.1.1.1"), nil) {
		t.Fatal("public blocked")
	}
	ip := netip.MustParseAddr("192.168.1.2")
	if !allowed(ip, map[netip.Addr]bool{ip: true}) {
		t.Fatal("explicit private allowlist not honored")
	}
	for _, v := range []string{"javascript:alert(1)", "file:///etc/passwd", "https://user:pass@example.com", "https://[fe80::1%25eth0]/"} {
		if _, e := parseURL(v); e == nil {
			t.Fatal("allowed URL", v)
		}
	}
}
func TestCRUD(t *testing.T) {
	a := &App{store: Store{dir: t.TempDir()}, slots: make(chan struct{}, 4), tokens: map[string]time.Time{}}
	call := func(m, p, uid, body string, header bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest(m, prefix+p, strings.NewReader(body))
		if uid != "" {
			r.Header.Set("X-Trim-Userid", uid)
		}
		if header {
			r.Header.Set("X-WebDock-Request", "1")
		}
		w := httptest.NewRecorder()
		a.ServeHTTP(w, r)
		return w
	}
	p := "/api/bookmarks"
	body := `{"name":"NAS","url":"https://example.com","category":"tools"}`
	if w := call("GET", p, "", "", true); w.Code != 401 {
		t.Fatal(w.Code)
	}
	if w := call("POST", p, "1000", body, false); w.Code != 403 {
		t.Fatal(w.Code)
	}
	w := call("POST", p, "1000", body, true)
	if w.Code != 201 {
		t.Fatal(w.Code, w.Body.String())
	}
	var b Bookmark
	json.Unmarshal(w.Body.Bytes(), &b)
	if w = call("GET", p, "1001", "", true); strings.TrimSpace(w.Body.String()) != "[]" {
		t.Fatal("isolation", w.Body.String())
	}
	if w = call("DELETE", p+"/"+b.ID, "1001", "", true); w.Code != 404 {
		t.Fatal(w.Code)
	}
	if w = call("PUT", p+"/"+b.ID, "1000", body, true); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if w = call("DELETE", p+"/"+b.ID, "1000", "", true); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if w = call("GET", p, "1000", "", true); strings.TrimSpace(w.Body.String()) != "[]" {
		t.Fatal(w.Body.String())
	}
}
