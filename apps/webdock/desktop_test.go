package main

import (
 "encoding/json"
 "net/http/httptest"
 "strings"
 "os"
 "path/filepath"
 "testing"
)
func TestDesktopValidation(t *testing.T){
 p:=defaultDesktop();if e:=validateDesktop(p);e!=nil{t.Fatal(e)}
 p.Tiles=json.RawMessage(`[{"id":"legacy","box":{"left":0,"top":0}}]`);if validateDesktop(p)!=nil{t.Fatal("legacy layout rejected")}
 p.Wallpaper="javascript:alert(1)";if validateDesktop(p)==nil{t.Fatal("invalid image allowed")}
 p.Wallpaper="data:image/png;base64,AAAA";if validateDesktop(p)==nil{t.Fatal("invalid PNG allowed")}
}
func TestDesktopIsolation(t *testing.T){
 a:=&App{store:Store{dir:t.TempDir()}}
 call:=func(method,uid,body string,header bool)*httptest.ResponseRecorder{
  r:=httptest.NewRequest(method,prefix+"/api/desktop",strings.NewReader(body))
  if uid!=""{r.Header.Set("X-Trim-Userid",uid)}
  if header{r.Header.Set("X-WebDock-Request","1")}
  w:=httptest.NewRecorder();a.ServeHTTP(w,r);return w
 }
 p:=defaultDesktop();p.Background="night";b,_:=json.Marshal(p)
 if w:=call("PUT","1000",string(b),false);w.Code!=403{t.Fatal(w.Code)}
 if w:=call("PUT","1000",string(b),true);w.Code!=200{t.Fatal(w.Code,w.Body.String())}
 for _,tc:=range []struct{uid,bg string}{{"1000","night"},{"1001","mist"}}{
  w:=call("GET",tc.uid,"",false);var got desktopPrefs
  if w.Code!=200||json.Unmarshal(w.Body.Bytes(),&got)!=nil||got.Background!=tc.bg{t.Fatal(w.Code,w.Body.String())}
 }
 if w:=call("GET","","",false);w.Code!=401{t.Fatal(w.Code)}
}

func TestDefaultWebsiteIcons(t *testing.T) {
 p:=defaultDesktop()
 if !p.Favicons||p.FaviconMode!="auto"{t.Fatal("website icons must default to enabled")}
 p.Favicons=false;p.FaviconMode="off"
 if e:=validateDesktop(p);e!=nil{t.Fatal(e)}
 p.FaviconMode="invalid"
 if e:=validateDesktop(p);e==nil{t.Fatal("invalid favicon mode accepted")}
}

func TestLargeDesktopCapacity(t *testing.T) {
 p:=defaultDesktop()
 for i:=0;i<maxBookmarks;i++{id:=newID();p.Order=append(p.Order,id);p.Icons[id]=iconPref{Image:"https://example.com/icon.png"}}

 if e:=validateDesktop(p);e!=nil{t.Fatal("large layout rejected",e)}
 p.Order=append(p.Order,newID())
 if validateDesktop(p)==nil{t.Fatal("oversized order accepted")}
}

func TestLegacyLayoutDiscarded(t *testing.T) {
 a:=&App{store:Store{dir:t.TempDir()}}
 p:=defaultDesktop();p.Tiles=json.RawMessage(`[{"id":"legacy","kind":"clock","box":{"left":123,"top":45,"width":240,"height":120}}]`)
 id:=newID();p.Order=append(p.Order,id);p.Icons[id]=iconPref{Image:"https://example.com/icon.png"};p.Background="night"
 raw,e:=json.Marshal(p);if e!=nil{t.Fatal(e)}
 file:=filepath.Join(a.store.dir,"desktop-1000.json")
 if e=os.WriteFile(file,raw,0600);e!=nil{t.Fatal(e)}
 call:=func(method,body string)*httptest.ResponseRecorder{
  r:=httptest.NewRequest(method,prefix+"/api/desktop",strings.NewReader(body))
  r.Header.Set("X-Trim-Userid","1000");r.Header.Set("X-WebDock-Request","1")
  w:=httptest.NewRecorder();a.ServeHTTP(w,r);return w
 }
 w:=call("GET","");var got desktopPrefs
 if w.Code!=200||json.Unmarshal(w.Body.Bytes(),&got)!=nil||string(got.Tiles)!="[]"||got.Background!="night"||len(got.Order)!=1||got.Icons[id].Image!=p.Icons[id].Image{t.Fatal("legacy read failed",w.Code,w.Body.String())}
 w=call("PUT",string(raw));if w.Code!=200{t.Fatal(w.Code,w.Body.String())}
 saved,e:=os.ReadFile(file);if e!=nil||json.Unmarshal(saved,&got)!=nil||string(got.Tiles)!="[]"||got.Order[0]!=id{t.Fatal("legacy layout was not discarded",e)}
}
