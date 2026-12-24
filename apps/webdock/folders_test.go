package main

import (
 "encoding/json"
 "net/http/httptest"
 "os"
 "path/filepath"
 "strings"
 "testing"
)

func TestFolderLibraryLifecycle(t *testing.T){
 a:=&App{store:Store{dir:t.TempDir()}}
 call:=func(method,path,uid,body string)*httptest.ResponseRecorder{
  r:=httptest.NewRequest(method,prefix+path,strings.NewReader(body));r.Header.Set("X-Trim-Userid",uid);r.Header.Set("X-WebDock-Request","1")
  w:=httptest.NewRecorder();a.ServeHTTP(w,r);return w
 }
 type snapshot struct{ID string `json:"id"`;Folders []Folder `json:"folders"`;Bookmarks []Bookmark `json:"bookmarks"`}
 read:=func(uid string)snapshot{
  w:=call("GET","/api/folders",uid,"");var v snapshot
  if w.Code!=200||json.Unmarshal(w.Body.Bytes(),&v)!=nil{t.Fatal(w.Code,w.Body.String())};return v
 }
 act:=func(uid string,data map[string]string,status int)snapshot{
  body,_:=json.Marshal(data);w:=call("POST","/api/folders",uid,string(body));var v snapshot
  if w.Code!=status{t.Fatal(data,w.Code,w.Body.String())}
  if status==200&&json.Unmarshal(w.Body.Bytes(),&v)!=nil{t.Fatal(w.Body.String())};return v
 }
 uid:="1000"
 id1,id2,id3:=newID(),newID(),newID()
 legacy:=[]Bookmark{{ID:id1,Name:"A",URL:"https://a.example/",Category:"NAS"},{ID:id2,Name:"B",URL:"https://b.example/",Category:"NAS"},{ID:id3,Name:"C",URL:"https://c.example/",Category:"Other"}}
 if e:=a.store.write(uid,legacy);e!=nil{t.Fatal(e)}
 path:=filepath.Join(a.store.dir,uid+".json");original,e:=os.ReadFile(path);if e!=nil{t.Fatal(e)}
 v:=read(uid);if len(v.Folders)!=2||len(v.Bookmarks)!=3{t.Fatal(v)}
 source,target:=v.Folders[0].ID,v.Folders[1].ID
 if v.Bookmarks[0].FolderID!=source||v.Bookmarks[1].FolderID!=source||v.Bookmarks[2].FolderID!=target||read(uid).Folders[0].ID!=source{t.Fatal("unstable migration",v)}
 v=act(uid,map[string]string{"action":"edit","id":source,"name":"Server","icon":"server"},200)
 if v.Bookmarks[0].ID!=id1||v.Bookmarks[0].FolderID!=source||v.Bookmarks[0].Category!="Server"||v.Folders[0].Icon!="server"{t.Fatal("rename",v)}
 act(uid,map[string]string{"action":"edit","id":source,"name":"Other","icon":"folder"},409)
 act(uid,map[string]string{"action":"edit","id":source,"name":"Server","icon":"server","image":"javascript:alert(1)"},400)
 v=act(uid,map[string]string{"action":"edit","id":source,"name":"Server","icon":"server","image":"https://example.com/icon.png"},200)
 if v.Folders[0].Image!="https://example.com/icon.png"{t.Fatal("custom icon not saved")}
 if read(uid).Folders[0].Image!=v.Folders[0].Image{t.Fatal("custom icon not persisted")}
 v=act(uid,map[string]string{"action":"create","name":"Empty","icon":"star"},200);empty:=v.ID
 if len(v.Folders)!=3||len(v.Bookmarks)!=3||empty==""{t.Fatal("empty folder",v)}
 if len(read("1001").Folders)!=0{t.Fatal("isolation")}
 act("1001",map[string]string{"action":"edit","id":source,"name":"Wrong"},404)
 v=act(uid,map[string]string{"action":"move","id":empty,"before":source},200)
 if v.Folders[0].ID!=empty{t.Fatal("move",v)}
 v=act(uid,map[string]string{"action":"merge","id":source,"target":target},200)
 if len(v.Folders)!=2||len(v.Bookmarks)!=3||v.Bookmarks[0].FolderID!=target||v.Bookmarks[0].Category!="Other"{t.Fatal("merge",v)}
 v=act(uid,map[string]string{"action":"delete","id":target,"mode":"keep"},200)
 if len(v.Folders)!=1||len(v.Bookmarks)!=3||v.Bookmarks[0].FolderID!=""||v.Bookmarks[0].Category!=""{t.Fatal("keep",v)}
 body:=`{"name":"D","url":"https://d.example/","folderId":"`+empty+`"}`
 if w:=call("POST","/api/bookmarks",uid,body);w.Code!=201{t.Fatal(w.Code,w.Body.String())}
 act(uid,map[string]string{"action":"delete","id":empty},400)
 v=act(uid,map[string]string{"action":"delete","id":empty,"mode":"delete"},200)
 if len(v.Folders)!=0||len(v.Bookmarks)!=3{t.Fatal("explicit delete",v)}
 if w:=call("POST","/api/bookmarks",uid,body);w.Code!=400{t.Fatal("deleted folder accepted",w.Code)}
 if w:=call("POST","/api/bookmarks/import",uid,`[{"name":"E","url":"https://e.example/","category":"Imported"},{"name":"invalid","url":"file:///etc/passwd"}]`);w.Code!=400{t.Fatal(w.Code)}
 if len(read(uid).Folders)!=0{t.Fatal("failed import persisted a folder")}
 if w:=call("POST","/api/bookmarks/import",uid,`[{"name":"E","url":"https://e.example/","category":"Imported"},{"name":"F","url":"https://f.example/","category":"Imported"}]`);w.Code!=200{t.Fatal(w.Code,w.Body.String())}
 v=read(uid);if len(v.Folders)!=1||len(v.Bookmarks)!=5||v.Bookmarks[3].FolderID!=v.Bookmarks[4].FolderID{t.Fatal("import relation",v)}
 after,e:=os.ReadFile(path);if e!=nil||string(original)!=string(after){t.Fatal("legacy backup changed",e)}
}
