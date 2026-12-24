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

// Set only by integration test builds; production reads the embedded Manifest.
var runtimeVersionOverride string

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
	if runtimeVersionOverride!="" {return runtimeVersionOverride}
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
	InstallState string `json:"installState"`
	InstallTarget string `json:"installTarget"`
	InstallMessage string `json:"installMessage"`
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
	dir string
}
func newUpdater() *updater {
	return &updater{s:updateState{Current:currentVersion(),Arch:runtime.GOARCH,State:"idle"}}
}
func (u *updater) snapshot(admin bool) updateState {
	u.mu.Lock();defer u.mu.Unlock()
	s:=u.s
	s.Admin=admin
	s.CanVerify=false
	r:=runtimeResultOf(u.dir)
	s.InstallState=r.State;s.InstallTarget=r.Target;s.InstallMessage=r.Message
	s.CanInstall=s.CanInstall&&admin&&r.State!="applying"
	return s
}
func (u *updater) startCheck() {
	u.mu.Lock()
	if u.s.State=="checking" || u.s.State=="downloading" || u.s.State=="applying" || time.Since(u.lastStart)<15*time.Second {u.mu.Unlock();return}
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
	u.s.Message="发现新版本"
	name:="webdock-"+u.s.Latest+"-linux-"+u.s.Arch
	if u.s.Arch!="amd64"&&u.s.Arch!="arm64"{u.s.Message+="；不支持当前架构";return}
	for _,a:=range best.Assets{
		if validDownload(a,best.Tag,name,maxUpdateBytes){u.pkg=a}
		if validDownload(a,best.Tag,"SHA256SUMS",64<<10){u.sums=a}
	}
	u.s.Total=u.pkg.Size
	u.s.CanInstall=u.dir!=""&&u.pkg.URL!=""&&u.sums.URL!=""&&validGitHubDigest(u.pkg.Digest)
	if u.dir=="" {u.s.Message+="；当前运行方式不支持二进制更新"}
	if u.pkg.URL==""||u.sums.URL==""||!validGitHubDigest(u.pkg.Digest){u.s.Message+="；缺少匹配的二进制或 GitHub SHA256 摘要"}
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
func validGitHubDigest(s string) bool {
 if !strings.HasPrefix(s,"sha256:"){return false}
 h:=strings.TrimPrefix(s,"sha256:")
 b,e:=hex.DecodeString(h);return e==nil&&len(b)==32&&strings.ToLower(h)==h
}
func (u *updater) startInstall() error {
 u.mu.Lock()
 if u.dir==""||!u.s.CanInstall|| (u.s.State!="available"&&u.s.State!="install_error"){u.mu.Unlock();return errors.New("没有可安装的新版本或当前不支持自动更新")}
 if runtimeResultOf(u.dir).State=="applying"{u.mu.Unlock();return errors.New("更新正在执行")}
 pkg,sums,target,dir:=u.pkg,u.sums,u.s.Latest,u.dir
 u.s.State="downloading";u.s.Bytes=0;u.s.Message="正在下载并验证新版本"
 u.mu.Unlock()
 go func(){
  e:=u.stage(dir,pkg,sums,target)
  u.mu.Lock();defer u.mu.Unlock()
  if e!=nil{u.s.State="install_error";u.s.Message=e.Error();return}
  u.s.State="applying";u.s.Message="校验通过，正在重启应用"
 }()
 return nil
}
func (u *updater) stage(dir string,pkg,sums releaseAsset,target string) error {
 ctx,cancel:=context.WithTimeout(context.Background(),2*time.Minute);defer cancel()
 c:=updateHTTP();defer c.CloseIdleConnections()
 if !validGitHubDigest(pkg.Digest) { return errors.New("缺少 GitHub SHA256 摘要") }
 candidate:=runtimeCandidate{Version:target,Hash:strings.TrimPrefix(pkg.Digest,"sha256:"),Size:pkg.Size}
 path,e:=runtimePath(dir,candidate);if e!=nil{return e}
 f,e:=os.CreateTemp(dir,".download-");if e!=nil{return errors.New("无法创建临时更新文件")}
 defer os.Remove(f.Name());defer f.Close()

 proxyCtx, stopProxy := context.WithTimeout(ctx, 30*time.Second)
 e = u.downloadAssets(proxyCtx, c, f, pkg, sums, true)
 stopProxy()
 if e != nil {
  if e = f.Truncate(0); e != nil { return e }
  if _, e = f.Seek(0, io.SeekStart); e != nil { return e }
  u.mu.Lock()
  u.s.Bytes = 0
  u.s.Message = "加速下载未成功，正在从 GitHub 直接下载"
  u.mu.Unlock()
  if e = u.downloadAssets(ctx, c, f, pkg, sums, false); e != nil { return e }
 }
 if e=f.Chmod(0700);e!=nil{return e}
 if e=f.Sync();e!=nil{return e}
 if e=f.Close();e!=nil{return e}
 if e=verifyRuntimeFile(f.Name(),candidate);e!=nil{return e}
 if e=os.Rename(f.Name(),path);e!=nil{return e}
 reportRuntime(dir,"applying",target,"下载校验完成，正在等待运行管理器")
 if e=writeRuntimeJSON(dir,"pending.json",candidate);e!=nil{
  reportRuntime(dir,"failed",target,"无法提交更新任务");_ = os.Remove(path);return e
 }
 return nil
}
func (a *App) updateAPI(w http.ResponseWriter,r *http.Request,p string,admin bool) {
 if a.updates==nil {fail(w,503,"更新服务不可用");return}
 switch {
 case p=="/api/update"&&r.Method=="GET":
 case p=="/api/update/check"&&r.Method=="POST":
  a.updates.startCheck()
 case p=="/api/update/install"&&r.Method=="POST":
  if !admin {fail(w,403,"仅 NAS 管理员可以更新应用");return}
  if e:=a.updates.startInstall();e!=nil{fail(w,409,e.Error());return}
 default: http.NotFound(w,r);return
 }
 reply(w,200,a.updates.snapshot(admin))
}

// Only validated release assets use the mirror. Release metadata stays on GitHub.
func fetchAsset(ctx context.Context, client *http.Client, asset releaseAsset, proxy bool) (*http.Response, error) {
	if !proxy {
		return updateGet(ctx, client, asset.URL)
	}
	const prefix = "https://github.com/" + releaseRepo + "/releases/download/webdock-v"
	if !strings.HasPrefix(asset.URL, prefix) {
		return nil, errors.New("无效的更新资源地址")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://gh-proxy.org/"+asset.URL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "WebDock/"+currentVersion())
	mirror := &http.Client{
		Transport: client.Transport,
		Timeout: client.Timeout,
		CheckRedirect: func(next *http.Request, via []*http.Request) error {
			dest := next.URL
			if len(via) >= 5 {
				return errors.New("更新重定向次数过多")
			}
			if dest.Scheme == "https" && dest.User == nil &&
				(dest.Host == "gh-proxy.org" || dest.Host == "gh-proxy.com") {
				return nil
			}
			if updateURLAllowed(dest) && dest.Hostname() != "api.github.com" {
				return nil
			}
			return errors.New("拒绝未知下载地址")
		},
	}
	res, err := mirror.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		return nil, fmt.Errorf("加速下载 HTTP %d", res.StatusCode)
	}
	return res, nil
}

func (u *updater) downloadAssets(ctx context.Context, client *http.Client, file *os.File, pkg, sums releaseAsset, proxy bool) error {
	list, err := fetchAsset(ctx, client, sums, proxy)
	if err != nil {
		return err
	}
	data, err := limitedBody(list.Body, 64<<10)
	list.Body.Close()
	if err != nil {
		return err
	}
	want, err := expectedHash(data, pkg.Name)
	if err != nil || pkg.Digest != "sha256:"+want {
		return errors.New("GitHub 摘要与 SHA256SUMS 不一致")
	}
	res, err := fetchAsset(ctx, client, pkg, proxy)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	hash := sha256.New()
	writer := io.MultiWriter(file, hash, &updateProgress{u:u})
	size, err := io.Copy(writer, io.LimitReader(res.Body, pkg.Size+1))
	if err != nil {
		return errors.New("二进制下载失败")
	}
	if size != pkg.Size || hex.EncodeToString(hash.Sum(nil)) != want {
		return errors.New("二进制大小或 SHA256 不匹配")
	}
	return nil
}
