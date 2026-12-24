package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed web/*
var assets embed.FS

const prefix = "/app/webdock"
const maxBookmarks = 10000
const maxImportBatch = 250
const maxImportBody = 4 << 20

var uidPattern = regexp.MustCompile(`^[0-9]{1,20}$`)
var idPattern = regexp.MustCompile(`^[a-f0-9]{32}$`)
var errBlocked = errors.New("address not permitted")

type Bookmark struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	URL      string `json:"url"`
	Category string `json:"category"`
	FolderID string `json:"folderId,omitempty"`
}
type Store struct {
	dir string
	mu  sync.Mutex
}

func (s *Store) readLegacy(uid string) ([]Bookmark, error) {
	b := []Bookmark{}
	raw, e := os.ReadFile(filepath.Join(s.dir, uid+".json"))
	if os.IsNotExist(e) {
		return b, nil
	}
	if e != nil {
		return nil, e
	}
	e = json.Unmarshal(raw, &b)
	if b == nil {
		b = []Bookmark{}
	}
	return b, e
}
func (s *Store) read(uid string) ([]Bookmark,error) {
 l,e:=s.readLibrary(uid);if e!=nil{return nil,e};return l.view(),nil
}
// Kept for compatibility with test fixtures and legacy array export.
func (s *Store) write(uid string, b []Bookmark) error {
	f, e := os.CreateTemp(s.dir, ".bookmarks-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if e = json.NewEncoder(f).Encode(b); e != nil {
		return e
	}
	if e = f.Sync(); e != nil {
		return e
	}
	if e = f.Close(); e != nil {
		return e
	}
	return os.Rename(f.Name(), filepath.Join(s.dir, uid+".json"))
}
func parseURL(raw string) (*url.URL, error) {
	if len(raw) > 2048 {
		return nil, errors.New("URL too long")
	}
	u, e := url.Parse(strings.TrimSpace(raw))
	if e != nil || u == nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.Opaque != "" || strings.ContainsAny(u.Host, "%\\") {
		return nil, errors.New("only HTTP/HTTPS URLs without credentials are allowed")
	}
	return u, nil
}
func validate(b *Bookmark) error {
	b.Name = strings.TrimSpace(b.Name)
	b.Category = strings.TrimSpace(b.Category)
	if b.Name == "" || len([]rune(b.Name)) > 80 || len([]rune(b.Category)) > 40 {
		return errors.New("invalid name or category")
	}
	u, e := parseURL(b.URL)
	if e == nil {
		b.URL = u.String()
	}
	return e
}
func newID() string {
	b := make([]byte, 16)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return hex.EncodeToString(b)
}
func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, msg string) {
	reply(w, status, map[string]string{"error": msg})
}
func decode(w http.ResponseWriter, r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if e := d.Decode(v); e != nil {
		return e
	}
	if e := d.Decode(new(any)); e != io.EOF {
		return errors.New("extra JSON")
	}
	return nil
}

type App struct {
	store     Store
	allowFile string
	slots     chan struct{}
	limitMu   sync.Mutex
	tokens    map[string]time.Time
	dev       bool
	updates *updater
}

func (a *App) user(r *http.Request) (string, bool) {
	if a.dev {
		return "1000", true
	}
	id := r.Header.Get("X-Trim-Userid")
	if !uidPattern.MatchString(id) {
		return "", false
	}
	return id, r.Header.Get("X-Trim-Isadmin") == "true"
}
func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https: http:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'")
	uid, admin := a.user(r)
	if uid == "" {
		fail(w, 401, "NAS session required")
		return
	}
	p := r.URL.Path
	if p != prefix && !strings.HasPrefix(p, prefix+"/") {
		http.NotFound(w, r)
		return
	}
	p = strings.TrimPrefix(p, prefix)
	if strings.HasPrefix(p, "/api/") {
		if r.Method != "GET" && r.Header.Get("X-WebDock-Request") != "1" {
			fail(w, 403, "request header required")
			return
		}
		if p == "/api/runtime-health" && r.Method=="GET" {
			reply(w,200,map[string]any{"version":currentVersion(),"abi":runtimeABI})
			return
		}
		if p == "/api/folders" {
			a.foldersAPI(w,r,uid)
			return
		}
		if p == "/api/desktop" {
			a.desktopAPI(w,r,uid)
			return
		}
		if p == "/api/update" || strings.HasPrefix(p, "/api/update/") {
			a.updateAPI(w,r,p,admin)
			return
		}
		if p == "/api/check" && r.Method == "POST" {
			a.check(w, r, uid, admin)
			return
		}
		if p == "/api/bookmarks" || strings.HasPrefix(p, "/api/bookmarks/") {
			a.bookmarks(w, r, uid, p)
			return
		}
		http.NotFound(w, r)
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" {
		w.WriteHeader(405)
		return
	}
	file := ""
	typ := ""
	switch p {
	case "", "/":
		file = "index.html"
		typ = "text/html; charset=utf-8"
	case "/desktop.js":
		file = "desktop.js"
		typ = "application/javascript; charset=utf-8"
	case "/app.js":
		file = "app.js"
		typ = "application/javascript; charset=utf-8"
	case "/style.css":
		file = "style.css"
		typ = "text/css; charset=utf-8"
	default:
		http.NotFound(w, r)
		return
	}
	b, e := assets.ReadFile("web/" + file)
	if e != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", typ)
	_, _ = w.Write(b)
}
func (a *App) bookmarks(w http.ResponseWriter, r *http.Request, uid, p string) {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	l, e := a.store.readLibrary(uid)
	if e != nil {
		fail(w, 500, "storage read failed")
		return
	}
	b := l.Bookmarks
	base := "/api/bookmarks"
	id := strings.TrimPrefix(p, base+"/")
	if p == base+"/import" {
		if r.Method != "POST" { w.WriteHeader(405); return }
		// Validate the entire bounded batch before any write; skip existing URLs.
		r.Body = http.MaxBytesReader(w,r.Body,maxImportBody)
		d := json.NewDecoder(r.Body)
		d.DisallowUnknownFields()
		var incoming []Bookmark
		if d.Decode(&incoming)!=nil || d.Decode(new(any))!=io.EOF || len(incoming)==0 || len(incoming)>maxImportBatch {
			fail(w,400,"invalid import batch");return
		}
		seen:=make(map[string]bool,len(b)+len(incoming))
		for _,item:=range b { seen[item.URL]=true }
		added:=0; duplicates:=0
		for _,item:=range incoming {
			if validate(&item)!=nil {fail(w,400,"invalid bookmark in import batch");return}
			if seen[item.URL] {duplicates++;continue}
			seen[item.URL]=true
			if e:=l.assign(&item);e!=nil{fail(w,400,e.Error());return}
			item.ID=newID()
			b=append(b,item);added++
		}
		if len(b)>maxBookmarks {fail(w,409,fmt.Sprintf("bookmark limit: %d",maxBookmarks));return}
		l.Bookmarks=b
		if added>0 && a.store.writeLibrary(uid,l)!=nil {fail(w,500,"storage write failed");return}
		reply(w,200,map[string]int{"added":added,"duplicates":duplicates,"remaining":maxBookmarks-len(b)})
		return
	}
	if p == base {
		switch r.Method {
		case "GET":
			reply(w, 200, l.view())
			return
		case "POST":
			if len(b) >= maxBookmarks {
				fail(w, 409, fmt.Sprintf("bookmark limit: %d", maxBookmarks))
				return
			}
			var item Bookmark
			if decode(w, r, &item) != nil || validate(&item) != nil {
				fail(w, 400, "invalid bookmark")
				return
			}
			if e:=l.assign(&item);e!=nil{fail(w,400,e.Error());return}
			item.ID = newID()
			b = append(b, item)
			l.Bookmarks=b
			if a.store.writeLibrary(uid,l) != nil {
				fail(w, 500, "storage write failed")
				return
			}
			reply(w, 201, l.view()[len(b)-1])
			return
		default:
			w.WriteHeader(405)
			return
		}
	}
	if !idPattern.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	for i, item := range b {
		if item.ID != id {
			continue
		}
		switch r.Method {
		case "PUT":
			var n Bookmark
			if decode(w, r, &n) != nil || validate(&n) != nil {
				fail(w, 400, "invalid bookmark")
				return
			}
			if e:=l.assign(&n);e!=nil{fail(w,400,e.Error());return}
			n.ID = id
			b[i] = n
			l.Bookmarks=b
			if a.store.writeLibrary(uid,l) != nil {
				fail(w, 500, "storage write failed")
				return
			}
			reply(w, 200, l.view()[i])
			return
		case "DELETE":
			b = append(b[:i], b[i+1:]...)
			l.Bookmarks=b
			if a.store.writeLibrary(uid,l) != nil {
				fail(w, 500, "storage write failed")
				return
			}
			reply(w, 200, map[string]bool{"ok": true})
			return
		default:
			w.WriteHeader(405)
			return
		}
	}
	http.NotFound(w, r)
}

var blockedPrefixes = []netip.Prefix{netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"), netip.MustParsePrefix("198.18.0.0/15"), netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"), netip.MustParsePrefix("240.0.0.0/4"), netip.MustParsePrefix("2001:db8::/32"), netip.MustParsePrefix("2001::/32"), netip.MustParsePrefix("2002::/16"), netip.MustParsePrefix("64:ff9b::/96"), netip.MustParsePrefix("64:ff9b:1::/48")}

func allowed(ip netip.Addr, allow map[netip.Addr]bool) bool {
	ip = ip.Unmap()
	if !ip.IsValid() || !ip.IsGlobalUnicast() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
		return false
	}
	for _, p := range blockedPrefixes {
		if p.Contains(ip) {
			return false
		}
	}
	if ip.IsPrivate() {
		return allow[ip]
	}
	if ip.Is6() && !netip.MustParsePrefix("2000::/3").Contains(ip) {
		return false
	}
	return true
}
func (a *App) allow(admin bool) map[netip.Addr]bool {
	m := map[netip.Addr]bool{}
	if !admin {
		return m
	}
	b, e := os.ReadFile(a.allowFile)
	if e != nil || len(b) > 16384 {
		return m
	}
	for _, line := range strings.Split(string(b), "\n") {
		v, e := netip.ParseAddr(strings.TrimSpace(strings.SplitN(line, "#", 2)[0]))
		if e == nil && v.Unmap().IsPrivate() {
			m[v.Unmap()] = true
		}
	}
	return m
}

type Check struct {
	State     string    `json:"state"`
	Code      int       `json:"code,omitempty"`
	MS        int64     `json:"ms"`
	Frame     string    `json:"frame"`
	Detail    string    `json:"detail"`
	CheckedAt time.Time `json:"checkedAt"`
}

func probe(ctx context.Context, u *url.URL, allow map[netip.Addr]bool) Check {
	start := time.Now()
	result := Check{State: "unknown", Frame: "unknown", CheckedAt: start}
	tr := &http.Transport{Proxy: nil, DisableKeepAlives: true, TLSHandshakeTimeout: 4 * time.Second, ResponseHeaderTimeout: 5 * time.Second, MaxResponseHeaderBytes: 64 << 10, DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
		h, p, e := net.SplitHostPort(addr)
		if e != nil {
			return nil, e
		}
		ips, e := net.DefaultResolver.LookupNetIP(ctx, "ip", h)
		if e != nil {
			return nil, e
		}
		if len(ips) == 0 {
			return nil, errBlocked
		}
		for _, ip := range ips {
			if !allowed(ip, allow) {
				return nil, errBlocked
			}
		}
		var last error
		for _, ip := range ips {
			c, e := (&net.Dialer{Timeout: 3 * time.Second}).DialContext(ctx, network, net.JoinHostPort(ip.String(), p))
			if e == nil {
				return c, nil
			}
			last = e
		}
		return nil, last
	}}
	defer tr.CloseIdleConnections()
	client := &http.Client{Transport: tr, Timeout: 8 * time.Second, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return errors.New("redirect limit")
		}
		_, e := parseURL(r.URL.String())
		return e
	}}
	req, e := http.NewRequestWithContext(ctx, "HEAD", u.String(), nil)
	if e != nil {
		result.Detail = "invalid URL"
		return result
	}
	req.Header.Set("User-Agent", "WebDock/0.1 (HEAD check)")
	res, e := client.Do(req)
	result.MS = time.Since(start).Milliseconds()
	if e != nil {
		result.State = "failed"
		result.Detail = "connection, DNS, TLS or timeout error"
		if errors.Is(e, errBlocked) {
			result.State = "blocked"
			result.Detail = "address blocked by probe policy"
		}
		return result
	}
	defer res.Body.Close()
	result.Code = res.StatusCode
	result.State = "reachable"
	result.Detail = "HTTP response received (HEAD)"
	if res.StatusCode >= 400 {
		result.State = "http_error"
		result.Detail = "server responded with HTTP error"
	}
	x := strings.ToUpper(strings.Join(res.Header.Values("X-Frame-Options"), ","))
	c := strings.ToLower(strings.Join(res.Header.Values("Content-Security-Policy"), ";"))
	if strings.Contains(x, "DENY") || strings.Contains(x, "SAMEORIGIN") || strings.Contains(c, "frame-ancestors") {
		result.Frame = "restricted"
		result.Detail += "; embedding policy present (browser decides)"
	}
	return result
}
func (a *App) check(w http.ResponseWriter, r *http.Request, uid string, admin bool) {
	var input struct {
		URL string `json:"url"`
	}
	if decode(w, r, &input) != nil {
		fail(w, 400, "invalid request")
		return
	}
	u, e := parseURL(input.URL)
	if e != nil {
		fail(w, 400, e.Error())
		return
	}
	select {
	case a.slots <- struct{}{}:
		defer func() { <-a.slots }()
	default:
		fail(w, 429, "too many checks")
		return
	}
	a.limitMu.Lock()
	now := time.Now()
	for k, v := range a.tokens {
		if now.Sub(v) > time.Minute {
			delete(a.tokens, k)
		}
	}
	if now.Sub(a.tokens[uid]) < 300*time.Millisecond {
		a.limitMu.Unlock()
		fail(w, 429, "check too frequent")
		return
	}
	a.tokens[uid] = now
	a.limitMu.Unlock()
	reply(w, 200, probe(r.Context(), u, a.allow(admin)))
}
func main() {
	socket := flag.String("socket", "", "Unix socket path")
	data := flag.String("data", "", "data directory")
	allow := flag.String("allow-file", "", "administrator LAN allowlist")
	dev := flag.Bool("dev", false, "local development only")
	health := flag.Bool("health", false, "check socket")
	supervise := flag.Bool("supervise",false,"run fixed FPK supervisor")
	runtimeDir := flag.String("runtime-dir","","private runtime directory")
	versionOnly := flag.Bool("version",false,"print version")
	flag.Parse()
	if *versionOnly {fmt.Println(currentVersion());return}
	if *supervise {
		if *dev||*socket==""||*data==""||*runtimeDir=="" {log.Fatal("invalid supervisor arguments")}
		base,e:=os.Executable();if e!=nil{log.Fatal(e)}
		ctx,stop:=signal.NotifyContext(context.Background(),syscall.SIGTERM,syscall.SIGINT);defer stop()
		if e=superviseRuntime(ctx,base,*socket,*data,*allow,*runtimeDir);e!=nil{log.Fatal(e)}
		return
	}
	if *health {
		c, e := net.DialTimeout("unix", *socket, time.Second)
		if e != nil {
			os.Exit(1)
		}
		c.Close()
		return
	}
	if *data == "" {
		log.Fatal("data required")
	}
	if e := os.MkdirAll(*data, 0700); e != nil {
		log.Fatal(e)
	}
	a := &App{store: Store{dir: *data}, allowFile: *allow, slots: make(chan struct{}, 4), tokens: map[string]time.Time{}, dev: *dev, updates: newUpdater()}
	if !*dev && *runtimeDir!="" {a.updates.dir=*runtimeDir}
	var l net.Listener
	var e error
	if *dev {
		l, e = net.Listen("tcp", "127.0.0.1:8787")
	} else {
		if *socket == "" {
			log.Fatal("socket required")
		}
		l, e = net.Listen("unix", *socket)
		if e == nil {
			e = os.Chmod(*socket, 0660)
		}
	}
	if e != nil {
		log.Fatal(e)
	}
	defer l.Close()
	s := &http.Server{Handler: a, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 32 << 10}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	go func() {
		<-ctx.Done()
		c, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()
		_ = s.Shutdown(c)
	}()
	a.updates.startCheck()
	fmt.Println("WebDock ready")
	if e = s.Serve(l); e != nil && !errors.Is(e, http.ErrServerClosed) {
		log.Fatal(e)
	}
}
