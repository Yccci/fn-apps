package main

import (
 "bytes"
 "encoding/base64"
 "encoding/json"
 "errors"
 "image"
 _ "image/jpeg"
 _ "image/png"
 "io"
 "net/http"
 "net/url"
 "os"
 "path/filepath"
 "regexp"
 "strings"
)

const layoutMaxBytes = 32 << 20
const maxDesktopTiles = 2000
const maxDesktopRow = 6000
type desktopBox struct {
 Left int `json:"left"`
 Top int `json:"top"`
 Width int `json:"width"`
 Height int `json:"height"`
}
type desktopTile struct {
 Box *desktopBox `json:"box,omitempty"`
 ID string `json:"id"`
 Kind string `json:"kind"`
 Ref string `json:"ref"`
 X int `json:"x"`
 Y int `json:"y"`
 W int `json:"w"`
 H int `json:"h"`
 Hidden bool `json:"hidden"`
}
type iconPref struct {
 Image string `json:"image"`
 // Retain the legacy field so saved configurations and binary rollback stay compatible.
 // The current UI always opens a new browser tab, regardless of this value.
 Open string `json:"open"`
}
type desktopPrefs struct {
 Schema int `json:"schema"`
 Background string `json:"background"`
 Wallpaper string `json:"wallpaper"`
 Color string `json:"color"`
 Blur int `json:"blur"`
 Shade int `json:"shade"`
 Opacity int `json:"opacity"`
 Radius int `json:"radius"`
 IconSize int `json:"iconSize"`
 Gap int `json:"gap"`
 Labels bool `json:"labels"`
 Dots bool `json:"dots"`
 Favicons bool `json:"favicons"`
 FaviconMode string `json:"faviconMode,omitempty"`
 Tiles []desktopTile `json:"tiles"`
 Order []string `json:"order"`
 Icons map[string]iconPref `json:"icons"`
}
func defaultDesktop() desktopPrefs {
 return desktopPrefs{Schema:1,Background:"mist",Color:"#243c4d",Blur:0,Shade:20,Opacity:74,Radius:22,IconSize:52,Gap:16,Labels:true,Dots:true,Favicons:true,FaviconMode:"auto",Tiles:[]desktopTile{},Order:[]string{},Icons:map[string]iconPref{}}
}
var colorRE=regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
var tileRE=regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)
func validDesktopImage(s string, max int) bool {
 if s=="" {return true}
 if strings.HasPrefix(s,"data:") {
  p:=strings.SplitN(s,",",2)
  if len(p)!=2 || (p[0]!="data:image/png;base64" && p[0]!="data:image/jpeg;base64") || len(p[1])>(max*4/3+8){return false}
  b,e:=base64.StdEncoding.DecodeString(p[1]);if e!=nil||len(b)>max{return false}
  c,format,e:=image.DecodeConfig(bytes.NewReader(b))
  return e==nil && c.Width>0 && c.Height>0 && c.Width<=4096 && c.Height<=4096 && ((format=="png"&&p[0]=="data:image/png;base64")||(format=="jpeg"&&p[0]=="data:image/jpeg;base64"))
 }
 if len(s)>2048{return false}
 u,e:=url.Parse(s)
 return e==nil&&u.Scheme=="https"&&u.Hostname()!=""&&u.User==nil&&u.Opaque==""&&(u.Port()==""||u.Port()=="443")
}
func validateDesktop(p desktopPrefs) error {
 bad:=errors.New("invalid desktop configuration")
 if p.Schema!=1 || !colorRE.MatchString(p.Color) || p.Blur<0||p.Blur>24||p.Shade<0||p.Shade>80||p.Opacity<0||p.Opacity>100||p.Radius<0||p.Radius>32||p.IconSize<36||p.IconSize>72||p.Gap<8||p.Gap>24{return bad}
 switch p.Background {case "mist","night","sand","forest","color","image":default:return bad}
 if !validDesktopImage(p.Wallpaper,2<<20) || (p.Background=="image"&&p.Wallpaper==""){return bad}
 if p.FaviconMode!=""&&p.FaviconMode!="auto"&&p.FaviconMode!="off"{return bad}
 if p.Tiles==nil||p.Order==nil||p.Icons==nil||len(p.Tiles)>maxDesktopTiles||len(p.Order)>maxBookmarks||len(p.Icons)>maxBookmarks{return bad}
 ids:=map[string]bool{}; refs:=map[string]bool{}; cells:=map[int]bool{}
 for _,t:=range p.Tiles{
  if b:=t.Box; b!=nil {
   if b.Left<0 || b.Left>100000 || b.Top<0 || b.Top>100000 ||
    b.Width<1 || b.Width>100000 || b.Height<96 || b.Height>32768 { return bad }
  }
  if !tileRE.MatchString(t.ID)||ids[t.ID]||t.X<0||t.Y<0||t.Y>maxDesktopRow||t.W<1||t.W>6||t.H<1||t.H>3||t.X+t.W>6{return bad}
  ids[t.ID]=true
  switch t.Kind{
  case "clock","status","search":if t.Ref!=""{return bad}
  case "group":if t.Ref==""||len([]rune(t.Ref))>40||t.W<2||t.H<2{return bad}
  case "bookmark":if !idPattern.MatchString(t.Ref){return bad}
  default:return bad
  }
  key:=t.Kind+"\x00"+t.Ref;if refs[key]{return bad};refs[key]=true
  if !t.Hidden{for y:=t.Y;y<t.Y+t.H;y++{for x:=t.X;x<t.X+t.W;x++{k:=y*6+x;if cells[k]{return bad};cells[k]=true}}}
 }
 ids=map[string]bool{}
 for _,id:=range p.Order{if !idPattern.MatchString(id)||ids[id]{return bad};ids[id]=true}
 for id,v:=range p.Icons{
  if !idPattern.MatchString(id)||!validDesktopImage(v.Image,128<<10)||(v.Open!=""&&v.Open!="iframe"&&v.Open!="tab"){return bad}
 }
 return nil
}
func (a *App) desktopAPI(w http.ResponseWriter,r *http.Request,uid string){
 a.store.mu.Lock();defer a.store.mu.Unlock()
 path:=filepath.Join(a.store.dir,"desktop-"+uid+".json")
 switch r.Method{
 case "GET":
  p:=defaultDesktop()
  f,e:=os.Open(path)
  if os.IsNotExist(e){reply(w,200,p);return}
  if e!=nil{fail(w,500,"desktop read failed");return};defer f.Close()
  p.FaviconMode="" // Legacy files did not distinguish the previous default from a choice.
  b,e:=io.ReadAll(io.LimitReader(f,layoutMaxBytes+1))
  if e!=nil||len(b)>layoutMaxBytes||json.Unmarshal(b,&p)!=nil||validateDesktop(p)!=nil{fail(w,500,"desktop configuration invalid");return}
  if p.FaviconMode==""{p.FaviconMode="auto";p.Favicons=true}else{p.Favicons=p.FaviconMode=="auto"}
  reply(w,200,p)
 case "PUT":
  r.Body=http.MaxBytesReader(w,r.Body,layoutMaxBytes)
  d:=json.NewDecoder(r.Body);d.DisallowUnknownFields()
  var p desktopPrefs
  if d.Decode(&p)!=nil||d.Decode(new(any))!=io.EOF||validateDesktop(p)!=nil{fail(w,400,"invalid desktop configuration");return}
  // Check serialized size as well as request size (JSON escaping can expand it).
  encoded,e:=json.Marshal(p)
  if e!=nil||len(encoded)+1>layoutMaxBytes{fail(w,413,"desktop configuration exceeds 32 MiB");return}
  f,e:=os.CreateTemp(a.store.dir,".desktop-")
  if e!=nil{fail(w,500,"desktop write failed");return}
  defer os.Remove(f.Name());defer f.Close()
  if _,e=f.Write(append(encoded,'\n'));e==nil{e=f.Sync()}
  if e==nil{e=f.Close()}
  if e==nil{e=os.Rename(f.Name(),path)}
  if e!=nil{fail(w,500,"desktop write failed");return}
  reply(w,200,p)
 default:w.WriteHeader(405)
 }
}
