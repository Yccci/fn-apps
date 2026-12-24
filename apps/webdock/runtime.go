package main

import (
 "context"
 "crypto/sha256"
 "debug/elf"
 "encoding/hex"
 "encoding/json"
 "errors"
 "fmt"
 "io"
 "log"
 "net"
 "net/http"
 "os"
 "os/exec"
 "path/filepath"
 "runtime"
 "strings"
 "syscall"
 "time"
)

// ABI 1: the FPK's supervisor stays fixed; the worker may be updated.
const runtimeABI = 1
type runtimeCandidate struct {
 Version string `json:"version"`
 Hash string `json:"sha256"`
 Size int64 `json:"size"`
}
type runtimeSelection struct {
 Active runtimeCandidate `json:"active"`
 Previous runtimeCandidate `json:"previous"`
}
type runtimeResult struct {
 State string `json:"state"`
 Target string `json:"target"`
 Message string `json:"message"`
}
func readRuntimeJSON(dir,name string,v any) error {
 f,e:=os.Open(filepath.Join(dir,name));if e!=nil{return e};defer f.Close()
 b,e:=limitedBody(f,32<<10);if e!=nil{return e}
 return json.Unmarshal(b,v)
}
func writeRuntimeJSON(dir,name string,v any) error {
 f,e:=os.CreateTemp(dir,".state-");if e!=nil{return e}
 defer os.Remove(f.Name());defer f.Close()
 if e=json.NewEncoder(f).Encode(v);e!=nil{return e}
 if e=f.Sync();e!=nil{return e}
 if e=f.Close();e!=nil{return e}
 if e=os.Rename(f.Name(),filepath.Join(dir,name));e!=nil{return e}
 if d,e:=os.Open(dir);e==nil{_ = d.Sync();_ = d.Close()}
 return nil
}
func runtimePath(dir string,c runtimeCandidate)(string,error){
 if _,ok:=parseVersion(c.Version);!ok{return "",errors.New("invalid runtime version")}
 h,e:=hex.DecodeString(c.Hash)
 if e!=nil||len(h)!=32||strings.ToLower(c.Hash)!=c.Hash||c.Size<=0||c.Size>maxUpdateBytes{return "",errors.New("invalid runtime metadata")}
 return filepath.Join(dir,"webdock-"+c.Version+"-"+c.Hash),nil
}
func verifyRuntimeFile(path string,c runtimeCandidate) error{
 st,e:=os.Lstat(path)
 if e!=nil{return e}
 if !st.Mode().IsRegular()||st.Size()!=c.Size{return errors.New("invalid binary size or type")}
 f,e:=os.Open(path);if e!=nil{return e};defer f.Close()
 h:=sha256.New();n,e:=io.Copy(h,io.LimitReader(f,maxUpdateBytes+1))
 if e!=nil||n!=c.Size||hex.EncodeToString(h.Sum(nil))!=c.Hash{return errors.New("runtime checksum mismatch")}
 ef,e:=elf.Open(path);if e!=nil{return errors.New("not an ELF executable")};defer ef.Close()
 if ef.Class!=elf.ELFCLASS64||ef.Data!=elf.ELFDATA2LSB|| (ef.Type!=elf.ET_EXEC&&ef.Type!=elf.ET_DYN){return errors.New("invalid ELF executable")}
 if (runtime.GOARCH=="amd64"&&ef.Machine!=elf.EM_X86_64)||(runtime.GOARCH=="arm64"&&ef.Machine!=elf.EM_AARCH64)||(runtime.GOARCH!="amd64"&&runtime.GOARCH!="arm64"){return errors.New("runtime architecture mismatch")}
 return nil
}
func runtimeNewer(a,b string)bool{av,ao:=parseVersion(a);bv,bo:=parseVersion(b);return ao&&bo&&newer(av,bv)}
func runtimeResultOf(dir string)runtimeResult{
 var r runtimeResult
 if dir!=""{_ = readRuntimeJSON(dir,"result.json",&r)}
 return r
}
func reportRuntime(dir,state,target,msg string){
 if e:=writeRuntimeJSON(dir,"result.json",runtimeResult{state,target,msg});e!=nil{log.Printf("runtime status: %v",e)}
}
type runtimeChild struct {cmd *exec.Cmd; done chan error; version string}
func launchRuntime(ctx context.Context,bin,ver,socket,data,allow,dir string)(*runtimeChild,error){
 if e:=ctx.Err();e!=nil{return nil,e}
 if st,e:=os.Lstat(socket);e==nil{
  if st.Mode()&os.ModeSocket==0{return nil,errors.New("unexpected socket path")}
  if e=os.Remove(socket);e!=nil{return nil,e}
 }else if !os.IsNotExist(e){return nil,e}
 cmd:=exec.Command(bin,"-socket",socket,"-data",data,"-allow-file",allow,"-runtime-dir",dir)
 cmd.Stdout=os.Stdout;cmd.Stderr=os.Stderr
 cmd.SysProcAttr=&syscall.SysProcAttr{Pdeathsig:syscall.SIGKILL}
 if e:=cmd.Start();e!=nil{return nil,e}
 log.Printf("runtime worker started: version=%s pid=%d",ver,cmd.Process.Pid)
 c:=&runtimeChild{cmd:cmd,done:make(chan error,1),version:ver}
 go func(){c.done<-cmd.Wait();close(c.done)}()
 return c,nil
}
func stopRuntime(c *runtimeChild){
 if c==nil{return}
 select{case <-c.done:return;default:}
 _=c.cmd.Process.Signal(syscall.SIGTERM)
 select{case <-c.done:return;case <-time.After(6*time.Second):}
 _=c.cmd.Process.Kill();<-c.done
}
func runtimeHealthy(socket,version string)bool{
 tr:=&http.Transport{DisableKeepAlives:true,DialContext:func(ctx context.Context,_,_ string)(net.Conn,error){return (&net.Dialer{Timeout:time.Second}).DialContext(ctx,"unix",socket)}}
 defer tr.CloseIdleConnections()
 client:=&http.Client{Transport:tr,Timeout:time.Second}
 req,e:=http.NewRequest("GET","http://localhost"+prefix+"/api/runtime-health",nil);if e!=nil{return false}
 req.Header.Set("X-Trim-Userid","0")
 res,e:=client.Do(req);if e!=nil{return false};defer res.Body.Close()
 var h struct{Version string `json:"version"`; ABI int `json:"abi"`}
 b,e:=limitedBody(res.Body,4096)
 return e==nil&&res.StatusCode==200&&json.Unmarshal(b,&h)==nil&&h.Version==version&&h.ABI==runtimeABI
}
func waitRuntime(ctx context.Context,c *runtimeChild,socket string,stable time.Duration)error{
 deadline:=time.NewTimer(12*time.Second+stable);defer deadline.Stop()
 tick:=time.NewTicker(250*time.Millisecond);defer tick.Stop()
 var since time.Time
 for {
  select{
  case <-ctx.Done():return ctx.Err()
  case e:=<-c.done:return fmt.Errorf("worker exited: %v",e)
  case <-deadline.C:return errors.New("worker health check timed out")
  case <-tick.C:
   if runtimeHealthy(socket,c.version){
    if since.IsZero(){since=time.Now()}
    if time.Since(since)>=stable{return nil}
   }else{since=time.Time{}}
  }
 }
}
func startRuntime(ctx context.Context,bin,ver,socket,data,allow,dir string,stable time.Duration)(*runtimeChild,error){
 c,e:=launchRuntime(ctx,bin,ver,socket,data,allow,dir);if e!=nil{return nil,e}
 if e=waitRuntime(ctx,c,socket,stable);e!=nil{stopRuntime(c);return nil,e}
 return c,nil
}
func cleanupRuntime(dir string,keep ...runtimeCandidate){
 names:=map[string]bool{}
 for _,c:=range keep{if p,e:=runtimePath(dir,c);e==nil{names[filepath.Base(p)]=true}}
 entries,_:=os.ReadDir(dir)
 for _,entry:=range entries{n:=entry.Name();if !entry.IsDir()&&strings.HasPrefix(n,"webdock-")&&!names[n]{_ = os.Remove(filepath.Join(dir,n))}}
}
// The supervisor is always the FPK's original executable. It never replaces itself.
func superviseRuntime(ctx context.Context,base,socket,data,allow,dir string)error{
 if e:=os.MkdirAll(dir,0700);e!=nil{return e}
 if e:=os.Chmod(dir,0700);e!=nil{return e}
 lock,e:=os.OpenFile(filepath.Join(dir,"supervisor.lock"),os.O_CREATE|os.O_RDWR,0600);if e!=nil{return e};defer lock.Close()
 if e=syscall.Flock(int(lock.Fd()),syscall.LOCK_EX|syscall.LOCK_NB);e!=nil{return errors.New("another supervisor is running")}
 defer syscall.Flock(int(lock.Fd()),syscall.LOCK_UN)
 baseVersion:=currentVersion()
 var sel runtimeSelection
 _=readRuntimeJSON(dir,"active.json",&sel)
 // An interrupted transaction never commits the candidate; keep the last good worker.
 pending:=filepath.Join(dir,"pending.json")
 var interrupted runtimeCandidate
 if readRuntimeJSON(dir,"pending.json",&interrupted)==nil||runtimeResultOf(dir).State=="applying"{
  _=os.Remove(pending);reportRuntime(dir,"failed",interrupted.Version,"上次更新中断，已恢复最后可用版本")
 }
 chosen:=runtimeCandidate{Version:baseVersion}
 start:=func(c runtimeCandidate,stable time.Duration)(*runtimeChild,error){
  path:=base
  if c.Hash!=""{var e error;path,e=runtimePath(dir,c);if e!=nil{return nil,e};if e=verifyRuntimeFile(path,c);e!=nil{return nil,e}}
  return startRuntime(ctx,path,c.Version,socket,data,allow,dir,stable)
 }
 var child *runtimeChild
 for _,c:=range []runtimeCandidate{sel.Active,sel.Previous}{
  if !runtimeNewer(c.Version,baseVersion)||c.Hash==""{continue}
  child,e=start(c,time.Second)
  if e==nil{chosen=c;break}
  reportRuntime(dir,"failed",c.Version,"已保存的运行版本启动失败，正在恢复")
 }
 if child==nil{child,e=start(chosen,0);if e!=nil{return e}}
 defer func(){stopRuntime(child);_ = os.Remove(socket)}()
 if chosen!=sel.Active {
  if chosen.Hash==""{sel=runtimeSelection{Active:chosen}}else{sel=runtimeSelection{Active:chosen}}
  if e=writeRuntimeJSON(dir,"active.json",sel);e!=nil{return e}
 }
 // Do not clean candidate files here: the worker can accept an update as soon as its socket is ready.
 // Cleanup is performed only after a completed switch or rollback.
 ticker:=time.NewTicker(500*time.Millisecond);defer ticker.Stop()
 for{
  select{
  case <-ctx.Done():return nil
  case <-child.done:
   if ctx.Err()!=nil{return nil}
   if chosen.Hash==""{return errors.New("base worker exited")}
   failed:=chosen.Version
   fallback:=sel.Previous
   if fallback.Hash==""||!runtimeNewer(fallback.Version,baseVersion){fallback=runtimeCandidate{Version:baseVersion}}
   child,e=start(fallback,time.Second)
   if e!=nil&&fallback.Hash!=""{fallback=runtimeCandidate{Version:baseVersion};child,e=start(fallback,0)}
   if e!=nil{return e}
   chosen=fallback;sel=runtimeSelection{Active:chosen}
   if e=writeRuntimeJSON(dir,"active.json",sel);e!=nil{return e}
   reportRuntime(dir,"failed",failed,"运行版本退出，已回滚到 "+chosen.Version)
   cleanupRuntime(dir,sel.Active)
  case <-ticker.C:
   var next runtimeCandidate
   if e=readRuntimeJSON(dir,"pending.json",&next);e!=nil{continue}
   path,pe:=runtimePath(dir,next)
   if pe==nil{pe=verifyRuntimeFile(path,next)}
   if pe!=nil||!runtimeNewer(next.Version,chosen.Version){
    log.Printf("candidate %s rejected: %v (running %s)",next.Version,pe,chosen.Version)
    _=os.Remove(pending);reportRuntime(dir,"failed",next.Version,"更新文件验证失败，旧版本继续运行");continue
   }
   log.Printf("applying runtime %s -> %s",chosen.Version,next.Version)
   reportRuntime(dir,"applying",next.Version,"正在切换运行版本并检测启动状态")
   stopRuntime(child);child=nil
   candidate,ce:=start(next,3*time.Second)
   if ce==nil{
    newSel:=runtimeSelection{Active:next,Previous:chosen}
    if ce=writeRuntimeJSON(dir,"active.json",newSel);ce==nil{
     sel=newSel;chosen=next;child=candidate
     _=os.Remove(pending)
     reportRuntime(dir,"success",next.Version,"更新成功，当前运行版本 "+next.Version)
     cleanupRuntime(dir,sel.Active,sel.Previous)
     continue
    }
    stopRuntime(candidate)
   }
   if ctx.Err()!=nil{return nil}
   log.Printf("update %s failed: %v",next.Version,ce)
   child,e=start(chosen,time.Second)
   if e!=nil&&chosen.Hash!=""{chosen=runtimeCandidate{Version:baseVersion};child,e=start(chosen,0);sel=runtimeSelection{Active:chosen};_ = writeRuntimeJSON(dir,"active.json",sel)}
   if e!=nil{return fmt.Errorf("rollback failed: %w",e)}
   _=os.Remove(pending)
   reportRuntime(dir,"failed",next.Version,"新版启动失败，已回滚到 "+chosen.Version)
   cleanupRuntime(dir,sel.Active,sel.Previous)
  }
 }
}
