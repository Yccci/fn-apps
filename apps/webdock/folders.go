package main

import (
 "encoding/json"
 "errors"
 "fmt"
 "io"
 "os"
 "path/filepath"
 "strings"
 "net/http"
)

const maxFolders = 10000
type Folder struct {
 ID string `json:"id"`
 Name string `json:"name"`
 Icon string `json:"icon"`
 Image string `json:"image,omitempty"`
}
type Library struct {
 Schema int `json:"schema"`
 Folders []Folder `json:"folders"`
 Bookmarks []Bookmark `json:"bookmarks"`
}
func validFolderName(name string) bool {
 return name!="" && len([]rune(name))<=40 && name!="未分类"
}
func validFolderIcon(icon string) bool {
 switch icon {case "", "folder","server","film","music","tools","book","game","star","globe","work","shopping":return true}
 return false
}
func (l *Library) folderIndex(id string) int {
 for i,f:=range l.Folders {if f.ID==id{return i}}
 return -1
}
func (l *Library) nameIndex(name string) int {
 for i,f:=range l.Folders {if f.Name==name{return i}}
 return -1
}
// Category is a response projection and a legacy input, not a stored relation.
func (l *Library) view() []Bookmark {
 names:=make(map[string]string,len(l.Folders))
 for _,f:=range l.Folders{names[f.ID]=f.Name}
 out:=make([]Bookmark,len(l.Bookmarks))
 for i,b:=range l.Bookmarks{b.Category=names[b.FolderID];out[i]=b}
 return out
}
func (l *Library) assign(b *Bookmark) error {
 if b.FolderID!="" {
  if l.folderIndex(b.FolderID)<0{return errors.New("收藏夹不存在，请刷新后重试")}
 } else if b.Category!="" && b.Category!="未分类" {
  i:=l.nameIndex(b.Category)
  if i<0{
   if !validFolderName(b.Category)||len(l.Folders)>=maxFolders{return errors.New("收藏夹名称无效或数量达到上限")}
   l.Folders=append(l.Folders,Folder{ID:newID(),Name:b.Category,Icon:"folder"})
   i=len(l.Folders)-1
  }
  b.FolderID=l.Folders[i].ID
 }
 b.Category=""
 return nil
}
func (s *Store) libraryPath(uid string) string{return filepath.Join(s.dir,"library-"+uid+".json")}
func (s *Store) readLibrary(uid string)(Library,error){
 l:=Library{Schema:1,Folders:[]Folder{},Bookmarks:[]Bookmark{}}
 raw,e:=os.ReadFile(s.libraryPath(uid))
 if e==nil{
  if e=json.Unmarshal(raw,&l);e!=nil{return l,e}
  if l.Schema!=1||l.Folders==nil||l.Bookmarks==nil||len(l.Folders)>maxFolders||len(l.Bookmarks)>maxBookmarks{return l,errors.New("invalid library")}
  ids:=map[string]bool{};names:=map[string]bool{}
  for _,f:=range l.Folders{if !idPattern.MatchString(f.ID)||ids[f.ID]||names[f.Name]||!validFolderName(f.Name)||!validFolderIcon(f.Icon)||!validDesktopImage(f.Image,128<<10){return l,errors.New("invalid folder")};ids[f.ID]=true;names[f.Name]=true}
  for _,b:=range l.Bookmarks{if b.FolderID!=""&&!ids[b.FolderID]{return l,errors.New("invalid folder reference")}}
  return l,nil
 }
 if !os.IsNotExist(e){return l,e}
 // Import the previous array only when the new store does not exist.
 // Persist IDs immediately so two clients see the same folders.
 b,e:=s.readLegacy(uid);if e!=nil{return l,e}
 byName:=map[string]string{}
 for _,item:=range b{
  name:=strings.TrimSpace(item.Category)
  if name!=""&&name!="未分类"{
   id:=byName[name]
   if id==""{id=newID();byName[name]=id;l.Folders=append(l.Folders,Folder{ID:id,Name:name,Icon:"folder"})}
   item.FolderID=id
  }
  item.Category=""
  l.Bookmarks=append(l.Bookmarks,item)
 }
 if len(b)>0{e=s.writeLibrary(uid,l)}
 return l,e
}
func (s *Store) writeLibrary(uid string,l Library) error{
 f,e:=os.CreateTemp(s.dir,".library-");if e!=nil{return e}
 defer os.Remove(f.Name());defer f.Close()
 if e=json.NewEncoder(f).Encode(l);e!=nil{return e}
 if e=f.Sync();e!=nil{return e}
 if e=f.Close();e!=nil{return e}
 return os.Rename(f.Name(),s.libraryPath(uid))
}
func (a *App) foldersAPI(w http.ResponseWriter,r *http.Request,uid string){
 a.store.mu.Lock();defer a.store.mu.Unlock()
 l,e:=a.store.readLibrary(uid);if e!=nil{fail(w,500,"收藏夹读取失败");return}
 if r.Method=="GET"{reply(w,200,map[string]any{"folders":l.Folders,"bookmarks":l.view()});return}
 if r.Method!="POST"{w.WriteHeader(405);return}
 var req struct{
  Action string `json:"action"`
  ID string `json:"id"`
  Name string `json:"name"`
  Icon string `json:"icon"`
  Image string `json:"image"`
  Target string `json:"target"`
  Mode string `json:"mode"`
  Before string `json:"before"`
 }
 r.Body=http.MaxBytesReader(w,r.Body,256<<10)
 decoder:=json.NewDecoder(r.Body);decoder.DisallowUnknownFields()
 if decoder.Decode(&req)!=nil||decoder.Decode(new(any))!=io.EOF{fail(w,400,"invalid folder request");return}
 req.Name=strings.TrimSpace(req.Name)
 index:=l.folderIndex(req.ID)
 resultID:=req.ID
 switch req.Action{
 case "create":
  if !validFolderName(req.Name)||!validFolderIcon(req.Icon)||!validDesktopImage(req.Image,128<<10){fail(w,400,"收藏夹名称或图标无效");return}
  if l.nameIndex(req.Name)>=0{fail(w,409,"收藏夹名称已存在");return}
  if len(l.Folders)>=maxFolders{fail(w,409,fmt.Sprintf("收藏夹上限 %d",maxFolders));return}
  resultID=newID();l.Folders=append(l.Folders,Folder{ID:resultID,Name:req.Name,Icon:req.Icon,Image:req.Image})
 case "edit":
  if index<0{fail(w,404,"收藏夹不存在");return}
  if !validFolderName(req.Name)||!validFolderIcon(req.Icon)||!validDesktopImage(req.Image,128<<10){fail(w,400,"收藏夹名称或图标无效");return}
  if i:=l.nameIndex(req.Name);i>=0&&i!=index{fail(w,409,"收藏夹名称已存在，请使用合并功能");return}
  l.Folders[index].Name=req.Name;l.Folders[index].Icon=req.Icon;l.Folders[index].Image=req.Image
 case "merge","delete":
  if index<0{fail(w,404,"收藏夹不存在");return}
  if req.Action=="merge"&&(req.Target==req.ID||l.folderIndex(req.Target)<0){fail(w,400,"目标收藏夹无效");return}
  if req.Action=="delete"&&req.Mode!="keep"&&req.Mode!="delete"{fail(w,400,"请选择删除方式");return}
  next:=make([]Bookmark,0,len(l.Bookmarks))
  for _,b:=range l.Bookmarks{
   if b.FolderID==req.ID{
    if req.Action=="delete"&&req.Mode=="delete"{continue}
    b.FolderID=""
    if req.Action=="merge"{b.FolderID=req.Target}
   }
   next=append(next,b)
  }
  l.Bookmarks=next;l.Folders=append(l.Folders[:index],l.Folders[index+1:]...)
  resultID="";if req.Action=="merge"{resultID=req.Target}
 case "move":
  if index<0||req.Before==req.ID||(req.Before!=""&&l.folderIndex(req.Before)<0){fail(w,400,"排序位置无效");return}
  f:=l.Folders[index];l.Folders=append(l.Folders[:index],l.Folders[index+1:]...)
  at:=len(l.Folders);if req.Before!=""{at=l.folderIndex(req.Before)}
  l.Folders=append(l.Folders,Folder{});copy(l.Folders[at+1:],l.Folders[at:]);l.Folders[at]=f
 default:fail(w,400,"invalid folder action");return
 }
 totalImageBytes:=0;for _,f:=range l.Folders{totalImageBytes+=len(f.Image)}
 if totalImageBytes>32<<20{fail(w,413,"收藏夹图标总容量超过 32 MiB");return}
 if e=a.store.writeLibrary(uid,l);e!=nil{fail(w,500,"收藏夹保存失败");return}
 reply(w,200,map[string]any{"id":resultID,"folders":l.Folders,"bookmarks":l.view()})
}
