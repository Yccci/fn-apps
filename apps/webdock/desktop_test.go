package main

import (
 "encoding/json"
 "net/http/httptest"
 "strings"
 "strconv"
 "testing"
)
func TestDesktopValidation(t *testing.T){
 p:=defaultDesktop();if e:=validateDesktop(p);e!=nil{t.Fatal(e)}
 p.Tiles=[]desktopTile{{ID:"a",Kind:"clock",X:0,Y:0,W:2,H:2},{ID:"b",Kind:"status",X:1,Y:1,W:2,H:1}}
 if validateDesktop(p)==nil{t.Fatal("overlap allowed")}
 p.Tiles[1].X=2;if validateDesktop(p)!=nil{t.Fatal("valid layout rejected")}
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
 for i:=0;i<maxDesktopTiles;i++{p.Tiles=append(p.Tiles,desktopTile{ID:"tile-"+strconv.Itoa(i),Kind:"bookmark",Ref:p.Order[i],X:0,Y:i*3,W:1,H:1})}
 if e:=validateDesktop(p);e!=nil{t.Fatal("large layout rejected",e)}
 p.Order=append(p.Order,newID())
 if validateDesktop(p)==nil{t.Fatal("oversized order accepted")}
 p.Order=p.Order[:maxBookmarks]
 p.Tiles=append(p.Tiles,desktopTile{ID:"extra",Kind:"bookmark",Ref:p.Order[maxDesktopTiles],X:1,Y:0,W:1,H:1})
 if validateDesktop(p)==nil{t.Fatal("oversized tile count accepted")}
}
