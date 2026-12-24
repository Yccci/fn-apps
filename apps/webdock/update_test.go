package main

import (
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestReleaseVersionSelection(t *testing.T) {
	list:=[]releaseInfo{
		{Tag:"other-v99.0.0"},
		{Tag:"webdock-v1.0.0",Draft:true},
		{Tag:"webdock-v2.0.0",Prerelease:true},
		{Tag:"webdock-v0.10.0"},
		{Tag:"webdock-v0.9.9"},
		{Tag:"webdock-v0.11.0-beta"},
	}
	r,_,ok:=latestRelease(list)
	if !ok||r.Tag!="webdock-v0.10.0"{t.Fatalf("selected %v",r.Tag)}
	for _,s:=range []string{"01.2.3","0.1","0.1.2-beta","0.1.-1","4294967296.0.0"}{
		if _,ok:=parseVersion(s);ok{t.Fatal("invalid accepted",s)}
	}
	if _,ok:=parseVersion(currentVersion());!ok{t.Fatal("manifest version invalid")}
}
func TestUpdateChecksum(t *testing.T){
	h:=strings.Repeat("a",64)
	name:="webdock-0.1.3-amd64.fpk"
	if got,e:=expectedHash([]byte(h+"  "+name+"\n"),name);e!=nil||got!=h{t.Fatal(got,e)}
	for _,s:=range []string{h+"  wrong.fpk","abc  "+name,h+"  "+name+"\n"+h+"  "+name}{
		if _,e:=expectedHash([]byte(s),name);e==nil{t.Fatal("accepted invalid checksum")}
	}
}
func TestUpdateURL(t *testing.T){
	for _,raw:=range []string{"http://github.com","https://github.com.evil.example","https://github.com:444","https://user@github.com","https://127.0.0.1"}{
		u,_:=url.Parse(raw);if updateURLAllowed(u){t.Fatal("allowed",raw)}
	}
	name:="webdock-0.1.3-amd64.fpk"
	a:=releaseAsset{Name:name,Size:1024,URL:"https://github.com/Yccci/fn-apps/releases/download/webdock-v0.1.3/"+name}
	if !validDownload(a,"webdock-v0.1.3",name,maxUpdateBytes){t.Fatal("valid asset rejected")}
	a.Size=maxUpdateBytes+1
	if validDownload(a,"webdock-v0.1.3",name,maxUpdateBytes){t.Fatal("oversize accepted")}
}
func TestUpdatePermission(t *testing.T){
	a:=&App{updates:newUpdater()}
	r:=httptest.NewRequest("POST",prefix+"/api/update/install",nil)
	r.Header.Set("X-Trim-Userid","1000")
	r.Header.Set("X-WebDock-Request","1")
	w:=httptest.NewRecorder()
	a.ServeHTTP(w,r)
	if w.Code!=403{t.Fatal(w.Code,w.Body.String())}
	r=httptest.NewRequest("GET",prefix+"/api/update",nil)
	w=httptest.NewRecorder()
	a.ServeHTTP(w,r)
	if w.Code!=401{t.Fatal(w.Code)}
}

func TestRuntimeDigest(t *testing.T){
 if !validGitHubDigest("sha256:"+strings.Repeat("a",64)){t.Fatal("valid digest rejected")}
 for _,s:=range []string{"","sha256:bad","sha256:"+strings.Repeat("A",64),"md5:"+strings.Repeat("a",64)}{if validGitHubDigest(s){t.Fatal("accepted",s)}}
 if _,e:=runtimePath(t.TempDir(),runtimeCandidate{Version:"../bad",Hash:strings.Repeat("a",64),Size:1});e==nil{t.Fatal("unsafe version")}
}
