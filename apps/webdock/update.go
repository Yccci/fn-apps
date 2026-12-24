package main

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed package/manifest
var updateManifest string

const releaseRepo = "Yccci/fn-apps"
const maxUpdateBytes = 64 << 20

type version [3]uint64

func parseVersion(s string) (version, bool) {
	var v version
	p := strings.Split(s, ".")
	if len(p) != 3 { return v, false }
	for i, part := range p {
		n, e := strconv.ParseUint(part, 10, 32)
		if e != nil || strconv.FormatUint(n, 10) != part { return v, false }
		v[i] = n
	}
	return v, true
}
func newer(a, b version) bool {
	for i := range a { if a[i] != b[i] { return a[i] > b[i] } }
	return false
}
func currentVersion() string {
	for _, line := range strings.Split(updateManifest, "\n") {
		if strings.HasPrefix(line, "version=") {
			return strings.TrimSpace(strings.TrimPrefix(line, "version="))
		}
	}
	return "unknown"
}

type releaseAsset struct {
	Name string `json:"name"`
	Size int64 `json:"size"`
	Digest string `json:"digest"`
	URL string `json:"browser_download_url"`
}
type releaseInfo struct {
	Tag string `json:"tag_name"`
	Draft bool `json:"draft"`
	Prerelease bool `json:"prerelease"`
	Body string `json:"body"`
	Assets []releaseAsset `json:"assets"`
}
func latestRelease(list []releaseInfo) (releaseInfo, version, bool) {
	var best releaseInfo
	var bv version
	found := false
	for _, r := range list {
		if r.Draft || r.Prerelease || !strings.HasPrefix(r.Tag, "webdock-v") { continue }
		v, ok := parseVersion(strings.TrimPrefix(r.Tag, "webdock-v"))
		if ok && (!found || newer(v, bv)) { best, bv, found = r, v, true }
	}
	return best, bv, found
}
func validDownload(a releaseAsset, tag, name string, limit int64) bool {
	return a.Name == name && a.Size > 0 && a.Size <= limit &&
		a.URL == "https://github.com/"+releaseRepo+"/releases/download/"+tag+"/"+name
}
func updateURLAllowed(u *url.URL) bool {
	if u == nil || u.Scheme != "https" || u.User != nil || (u.Port() != "" && u.Port() != "443") { return false }
	switch strings.ToLower(u.Hostname()) {
	case "api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com": return true
	}
	return false
}
func updateHTTP() *http.Client {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.Proxy = nil
	t.ResponseHeaderTimeout = 12*time.Second
	t.MaxResponseHeaderBytes = 64<<10
	return &http.Client{Transport:t, Timeout:90*time.Second, CheckRedirect:func(r *http.Request, via []*http.Request) error {
		if len(via)>=5 || !updateURLAllowed(r.URL) { return errors.New("update redirect refused") }
		return nil
	}}
}
func updateGet(ctx context.Context, c *http.Client, raw string) (*http.Response,error) {
	req,e := http.NewRequestWithContext(ctx,"GET",raw,nil)
	if e!=nil {return nil,e}
	if !updateURLAllowed(req.URL) {return nil,errors.New("update URL refused")}
	req.Header.Set("User-Agent","WebDock/"+currentVersion())
	if req.URL.Hostname()=="api.github.com" {
		req.Header.Set("Accept","application/vnd.github+json")
		req.Header.Set("X-GitHub-Api-Version","2022-11-28")
	}
	res,e:=c.Do(req)
	if e!=nil{return nil,errors.New("无法连接 GitHub 或请求超时")}
	if res.StatusCode!=200 {res.Body.Close();return nil,fmt.Errorf("GitHub HTTP %d",res.StatusCode)}
	return res,nil
}
func limitedBody(r io.Reader, max int64) ([]byte,error) {
	b,e:=io.ReadAll(io.LimitReader(r,max+1))
	if e!=nil{return nil,e}
	if int64(len(b))>max{return nil,errors.New("response exceeds size limit")}
	return b,nil
}
type updateState struct {
	Current string `json:"current"`
	Latest string `json:"latest"`
	Arch string `json:"arch"`
	Notes string `json:"notes"`
	State string `json:"state"`
	Message string `json:"message"`
	CanInstall bool `json:"canInstall"`
	CanVerify bool `json:"canVerify"`
	Admin bool `json:"admin"`
	Bytes int64 `json:"bytes"`
	Total int64 `json:"total"`
	CheckedAt time.Time `json:"checkedAt"`
}
type updater struct {
	mu sync.Mutex
	s updateState
	pkg, sums releaseAsset
	lastStart time.Time
}
func newUpdater() *updater {
	return &updater{s:updateState{Current:currentVersion(),Arch:runtime.GOARCH,State:"idle"}}
}
func (u *updater) snapshot(admin bool) updateState {
	u.mu.Lock();defer u.mu.Unlock()
	s:=u.s
	s.Admin=admin
	s.CanVerify=s.CanVerify&&admin
	return s
}
func (u *updater) startCheck() {
	u.mu.Lock()
	if u.s.State=="checking" || u.s.State=="verifying" || time.Since(u.lastStart)<15*time.Second {u.mu.Unlock();return}
	u.lastStart=time.Now()
	u.s=updateState{Current:currentVersion(),Arch:runtime.GOARCH,State:"checking"}
	u.pkg,u.sums=releaseAsset{},releaseAsset{}
	u.mu.Unlock()
	go u.check()
}
func (u *updater) check() {
	ctx,cancel:=context.WithTimeout(context.Background(),45*time.Second);defer cancel()
	c:=updateHTTP();defer c.CloseIdleConnections()
	var best releaseInfo
	var bv version
	found:=false
	var err error
	for page:=1;page<=10;page++ {
		raw:=fmt.Sprintf("https://api.github.com/repos/%s/releases?per_page=100&page=%d",releaseRepo,page)
		res,e:=updateGet(ctx,c,raw)
		if e!=nil{err=e;break}
		data,e:=limitedBody(res.Body,8<<20);res.Body.Close()
		if e!=nil{err=e;break}
		var list []releaseInfo
		if e=json.Unmarshal(data,&list);e!=nil{err=errors.New("GitHub Release 数据无效");break}
		if r,v,ok:=latestRelease(list);ok&&(!found||newer(v,bv)){best,bv,found=r,v,true}
		if len(list)<100{break}
		if page==10 {err=errors.New("Release 数量超过检查上限")}
	}
	u.mu.Lock();defer u.mu.Unlock()
	u.s.CheckedAt=time.Now()
	if err!=nil {u.s.State="error";u.s.Message=err.Error();return}
	cur,ok:=parseVersion(u.s.Current)
	if !ok {u.s.State="error";u.s.Message="当前版本号无效";return}
	if !found {u.s.State="error";u.s.Message="没有找到 WebDock 正式版本";return}
	u.s.Latest=strings.TrimPrefix(best.Tag,"webdock-v")
	if !newer(bv,cur){u.s.State="current";u.s.Message="当前已是最新版本";return}
	u.s.State="available"
	notes:=[]rune(best.Body);if len(notes)>6000{notes=notes[:6000]}
	u.s.Notes=string(notes)
	u.s.Message="发现新版本；当前未接入经过验证的 fnOS 自动安装接口"
	name:="webdock-"+u.s.Latest+"-"+u.s.Arch+".fpk"
	if u.s.Arch!="amd64"&&u.s.Arch!="arm64"{u.s.Message+="；不支持当前架构";return}
	for _,a:=range best.Assets{
		if validDownload(a,best.Tag,name,maxUpdateBytes){u.pkg=a}
		if validDownload(a,best.Tag,"SHA256SUMS",64<<10){u.sums=a}
	}
	u.s.CanVerify=u.pkg.URL!=""&&u.sums.URL!=""
	u.s.Total=u.pkg.Size
	if !u.s.CanVerify{u.s.Message+="；缺少匹配安装包或校验文件"}
}
func expectedHash(data []byte, name string) (string,error) {
	found:=""
	for _,line:=range strings.Split(string(data),"\n"){
		f:=strings.Fields(line)
		if len(f)!=2 || strings.TrimPrefix(f[1],"*")!=name {continue}
		b,e:=hex.DecodeString(f[0])
		if e!=nil||len(b)!=32||found!=""{return "",errors.New("SHA256SUMS 格式无效")}
		found=strings.ToLower(f[0])
	}
	if found==""{return "",errors.New("缺少匹配的 SHA256 校验值")}
	return found,nil
}
type updateProgress struct {u *updater; n int64}
func (p *updateProgress) Write(b []byte)(int,error){
	p.n+=int64(len(b));p.u.mu.Lock();p.u.s.Bytes=p.n;p.u.mu.Unlock()
	return len(b),nil
}
func (u *updater) startVerify(dir string) error {
	u.mu.Lock()
	if u.s.State!="available"&&u.s.State!="verify_error" {u.mu.Unlock();return errors.New("没有可校验的新版本或任务正在执行")}
	if !u.s.CanVerify {u.mu.Unlock();return errors.New("缺少安装包或校验文件")}
	pkg,sums:=u.pkg,u.sums
	u.s.State="verifying";u.s.Bytes=0;u.s.Message="正在下载并校验安装包（不会安装）"
	u.mu.Unlock()
	go func(){
		e:=u.verify(dir,pkg,sums)
		u.mu.Lock();defer u.mu.Unlock()
		if e!=nil{u.s.State="verify_error";u.s.Message=e.Error();return}
		u.s.State="verified";u.s.Message="SHA256 校验通过；自动安装接口未确认，更新已安全停止，临时安装包已清理"
	}()
	return nil
}
func (u *updater) verify(dir string,pkg,sums releaseAsset) error {
	ctx,cancel:=context.WithTimeout(context.Background(),2*time.Minute);defer cancel()
	c:=updateHTTP();defer c.CloseIdleConnections()
	res,e:=updateGet(ctx,c,sums.URL);if e!=nil{return e}
	data,e:=limitedBody(res.Body,64<<10);res.Body.Close();if e!=nil{return e}
	want,e:=expectedHash(data,pkg.Name);if e!=nil{return e}
	if pkg.Digest!=""&&pkg.Digest!="sha256:"+want{return errors.New("GitHub 摘要与 SHA256SUMS 不一致")}
	// Only a private temporary file, never exposed to the browser or installer.
	f,e:=os.CreateTemp(dir,".update-*.fpk");if e!=nil{return errors.New("无法创建临时更新文件")}
	defer os.Remove(f.Name());defer f.Close()
	res,e=updateGet(ctx,c,pkg.URL);if e!=nil{return e};defer res.Body.Close()
	h:=sha256.New()
	n,e:=io.Copy(io.MultiWriter(f,h,&updateProgress{u:u}),io.LimitReader(res.Body,pkg.Size+1))
	if e!=nil{return errors.New("安装包下载失败")}
	if n!=pkg.Size||hex.EncodeToString(h.Sum(nil))!=want{return errors.New("安装包大小或 SHA256 不匹配")}
	if e=f.Sync();e!=nil{return errors.New("临时安装包写入失败")}
	return nil
}
func (a *App) updateAPI(w http.ResponseWriter,r *http.Request,p string,admin bool) {
	if a.updates==nil {fail(w,503,"更新服务不可用");return}
	switch {
	case p=="/api/update"&&r.Method=="GET":
	case p=="/api/update/check"&&r.Method=="POST":
		a.updates.startCheck()
	case p=="/api/update/verify"&&r.Method=="POST":
		if !admin {fail(w,403,"仅 NAS 管理员可以校验更新包");return}
		if e:=a.updates.startVerify(a.store.dir);e!=nil{fail(w,409,e.Error());return}
	default: http.NotFound(w,r);return
	}
	reply(w,200,a.updates.snapshot(admin))
}
