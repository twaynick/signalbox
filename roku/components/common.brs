' Shared helpers for SignalBox screens: colors, API calls, media addresses and small UI bits.

function theme() as object
  a = accent()
  return {
    bg: "0x0A0C10FF", card: "0x111318FF", card2: "0x161A21FF", line: "0x1F2733FF",
    text: "0xC8D6E5FF", muted: "0x8798ADFF", bright: "0xE6EDF5FF", white: "0xFFFFFFFF",
    cyan: a.hex + "FF", cyanDim: a.hex + "33", amber: "0xFFC230FF", green: "0x00FF9DFF", red: "0xFF5470FF", violet: "0xA78BFAFF"
  }
end function

' Colour themes, the same five as the web app. "cyan" below means "the accent" everywhere in the app.
function themes() as object
  return [
    { id: "cyan", name: "Cyan", hex: "0x00E5FF" }, { id: "amber", name: "Amber", hex: "0xFFB020" },
    { id: "green", name: "Green", hex: "0x00FF9D" }, { id: "violet", name: "Violet", hex: "0xA78BFA" }, { id: "pink", name: "Pink", hex: "0xFF4FD8" }
  ]
end function

function accent() as object
  t = invalid
  if m.global <> invalid then t = m.global.theme
  for each x in themes()
    if t <> invalid and x.id = t then return x
  end for
  return themes()[0]
end function

' The picture for a focused button or card in the theme's colour (made per theme, because a
' ButtonGroup can't tint its focus picture)
function accentImg(name as string) as string
  a = accent()
  if a.id = "cyan" then return "pkg:/images/" + name + ".9.png"
  return "pkg:/images/" + name + "_" + a.id + ".9.png"
end function

' Screens and tiles are drawn in cyan in their XML; this repaints a node and everything in it
' in the chosen theme. Colours keep their own transparency.
sub paintAccent(node as object)
  a = accent()
  if a.id = "cyan" or node = invalid then return
  for each f in ["color", "blendColor", "textColor", "rowLabelColor", "focusedColor"]
    if node.HasField(f) then
      v = colorHex(node.GetField(f))
      if Left(v, 8) = "0x00E5FF" then
        nv = a.hex + Mid(v, 9, 2)
        ' The field keeps its own type: a number stays a number (SetField won't convert)
        cur = node.GetField(f)
        if type(cur) = "roString" or type(cur) = "String" then node.SetField(f, nv) else node.SetField(f, hexInt(nv))
      end if
    end if
  end for
  for each f in ["uri", "focusBitmapUri"]
    if node.HasField(f) then
      u = node.GetField(f)
      if type(u) = "roString" or type(u) = "String" then
        if u = "pkg:/images/btn_focus.9.png" then node.SetField(f, accentImg("btn_focus"))
        if u = "pkg:/images/card_focus.9.png" then node.SetField(f, accentImg("card_focus"))
      end if
    end if
  end for
  for i = 0 to node.GetChildCount() - 1
    paintAccent(node.GetChild(i))
  end for
end sub

' "0xRRGGBBAA" as the signed 32-bit number Roku keeps colours in
function hexInt(s as string) as integer
  n = 0#
  for i = 3 to 10
    n = n * 16 + Instr(1, "0123456789ABCDEF", UCase(Mid(s, i, 1))) - 1
  end for
  if n >= 2147483648# then n = n - 4294967296#
  return Int(n)
end function

' A colour field as "0xRRGGBBAA" (Roku hands colours back as numbers)
function colorHex(v as dynamic) as string
  if v = invalid then return ""
  if type(v) = "roString" or type(v) = "String" then return UCase(v)
  n = v
  if n < 0 then n = n + 4294967296#
  s = ""
  for i = 1 to 8
    d = Int(n - Int(n / 16) * 16)
    s = Mid("0123456789ABCDEF", d + 1, 1) + s
    n = Int(n / 16)
  end for
  return "0x" + s
end function

' State → color, matching the web app's Watchlist
function stateColor(state as string) as string
  t = theme()
  if state = "downloading" or state = "partial" then return t.cyan
  if state = "unpacking" then return t.violet
  if state = "ready" or state = "importing" then return t.green
  if state = "waiting" or state = "searching" then return t.amber
  if state = "stuck" or state = "denied" or state = "missing" then return t.red
  if state = "queued" then return "0x5FB8C9FF"
  return t.muted
end function


' Pictures and video from SignalBox need the TV's media key; pictures from elsewhere (TMDB) don't.
function mediaUrl(path as dynamic) as string
  if path = invalid or path = "" then return ""
  if Left(path, 4) = "http" then return path
  sep = "?"
  if Instr(1, path, "?") > 0 then sep = "&"
  url = m.global.server + path + sep + "k=" + m.global.mediaKey
  if m.global.profileId <> "" then url = url + "&p=" + m.global.profileId
  return url
end function

' The blurred strip of a backdrop that shows through the menu (a Roku can't blur, so SignalBox does it)
function glassUrl(fanart as string, width as integer) as string
  if Left(fanart, 4) <> "http" then return ""
  return mediaUrl("/api/tv/glass.png?w=" + width.ToStr() + "&src=" + fanart.EncodeUriComponent())
end function

function clockText(seconds as dynamic) as string
  s = Int(seconds)
  if s < 0 then s = 0
  h = Int(s / 3600)
  mm = Int((s - h * 3600) / 60)
  ss = s - h * 3600 - mm * 60
  if h > 0 then return h.ToStr() + ":" + pad2(mm) + ":" + pad2(ss)
  return mm.ToStr() + ":" + pad2(ss)
end function

function pad2(n as integer) as string
  if n < 10 then return "0" + n.ToStr()
  return n.ToStr()
end function

' Fonts bundled with the app: "regular", "semibold", "bold" (Exo 2) and "mono" (Share Tech Mono)
function fnt(kind as string, size as integer) as object
  f = CreateObject("roSGNode", "Font")
  if kind = "mono" then
    f.uri = "pkg:/fonts/ShareTechMono-Regular.ttf"
  else if kind = "bold" then
    f.uri = "pkg:/fonts/Exo2-ExtraBold.ttf"
  else if kind = "semibold" then
    f.uri = "pkg:/fonts/Exo2-SemiBold.ttf"
  else
    f.uri = "pkg:/fonts/Exo2-Regular.ttf"
  end if
  f.size = size
  return f
end function

' A label in one call
function lbl(parent as object, text as string, kind as string, size as integer, color as string, x as integer, y as integer, width = 0 as integer) as object
  l = parent.CreateChild("Label")
  l.text = text
  l.font = fnt(kind, size)
  l.color = color
  l.translation = [x, y]
  if width > 0 then
    l.width = width
    l.wrap = false
  end if
  return l
end function

function minutesText(seconds as dynamic) as string
  mins = Int(seconds / 60 + 0.5)
  if mins >= 60 then return Int(mins / 60).ToStr() + " h " + (mins Mod 60).ToStr() + " min"
  return mins.ToStr() + " min"
end function




' "#00e5ff" (from SignalBox) → "0x00E5FFFF" (Roku)
function hexColor(s as dynamic) as string
  if s = invalid or Left(s, 1) <> "#" or Len(s) <> 7 then return "0x8798ADFF"
  return "0x" + UCase(Mid(s, 2)) + "FF"
end function

' "2018-03-04T02:00:00Z" → "Mar 4, 2018"
function dateText(iso as string) as string
  d = CreateObject("roDateTime")
  d.FromISO8601String(iso)
  d.ToLocalTime()
  months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return months[d.GetMonth() - 1] + " " + d.GetDayOfMonth().ToStr() + ", " + d.GetYear().ToStr()
end function

' A content node with SignalBox's extra fields
function item(parent as object, fields as object) as object
  n = parent.CreateChild("ContentNode")
  extra = {}
  for each k in fields
    if k = "title" or k = "HDPosterUrl" or k = "ShortDescriptionLine1" or k = "Description" then
      n.SetField(k, fields[k])
    else
      extra[k] = fields[k]
    end if
  end for
  n.AddFields(extra)
  return n
end function

' "12 movies · 3 shows"
function inCategory(x as object) as string
  out = []
  if x.movies > 0 then out.Push(countText(x.movies, "movie", "movies"))
  if x.shows > 0 then out.Push(countText(x.shows, "show", "shows"))
  return out.Join(" · ")
end function

' "1 album", "4 albums"
function countText(n as integer, one as string, many as string) as string
  if n = 1 then return "1 " + one
  return n.ToStr() + " " + many
end function

function orEmpty(v as dynamic) as string
  if v = invalid then return ""
  return v.ToStr()
end function

' A request body whose keys keep their capitals. On a real Roku, object literals like { pairId: x }
' store their keys in lowercase, and SignalBox would get "pairid". AddReplace keeps the case.
function keepCase(pairs as object) as object
  aa = {}
  for i = 0 to pairs.Count() - 2 step 2
    aa.AddReplace(pairs[i], pairs[i + 1])
  end for
  return aa
end function

' Small settings kept on this TV (the subtitle choice)
function regGet(key as string) as string
  r = CreateObject("roRegistrySection", "signalbox")
  if r.Exists(key) then return r.Read(key)
  return ""
end function

sub regSet(key as string, value as string)
  r = CreateObject("roRegistrySection", "signalbox")
  r.Write(key, value)
  r.Flush()
end sub

' The subtitle choice: "" = follow the TV's caption setting, "off", or a language (eng, spa…)
function subsPref() as string
  return regGet("subs")
end function

' The profile pictures SignalBox offers (public/avatars/<id>.png on the server)
function avatarIds() as object
  return ["robot", "ghost", "cat", "bear", "fox", "owl", "alien", "rocket", "planet", "star", "bolt", "headphones", "popcorn", "gamepad", "crown", "leaf"]
end function

' The colours people can put behind their picture or letter (same list as the server and the web; the light end of each)
function avatarBgs() as object
  return [{ id: "cyan", hex: "0x2EE6FFFF" }, { id: "blue", hex: "0x4F8CFFFF" }, { id: "violet", hex: "0xB9A3FFFF" }, { id: "pink", hex: "0xFF6BE0FF" }, { id: "red", hex: "0xFF6B84FF" }, { id: "orange", hex: "0xFF9A3DFF" }, { id: "amber", hex: "0xFFD04DFF" }, { id: "lime", hex: "0xA8EA6AFF" }, { id: "green", hex: "0x3DF5B0FF" }, { id: "teal", hex: "0x2DD4BFFF" }, { id: "brown", hex: "0xD39B6AFF" }, { id: "slate", hex: "0x8A9BB5FF" }]
end function

function avatarBgColor(id as dynamic) as string
  if id = invalid or id = "" then return ""
  for each x in avatarBgs()
    if x.id = id then return x.hex
  end for
  return ""
end function

' Just the white drawing, to put on a background colour
function avatarLineUrl(id as dynamic) as string
  if id = invalid or id = "" then return ""
  return m.global.server + "/avatars/line/" + id + ".png"
end function

function avatarUrl(id as dynamic) as string
  if id = invalid or id = "" then return ""
  return m.global.server + "/avatars/" + id + ".png"
end function

' A pill-shaped chip: sizes the pill to the words and centres them in it, both ways.
' The width comes from the font itself (localBoundingRect), with a guess if the TV can't measure yet.
function centerChip(bg as object, tx as object, pad as integer, height as integer, guessPerChar as integer) as integer
  w = 0
  ' A label with a width set reports that width, not its words': let it size itself to the text first
  tx.width = 0
  tx.height = 0
  r = tx.localBoundingRect()
  if r <> invalid and r.width > 0 then w = Int(r.width + 0.5)
  if w = 0 then w = Len(tx.text) * guessPerChar
  total = w + pad * 2
  ' One picture per chip height (30, 34, 40): a 9-patch can't be drawn shorter than its corners, and a taller pill leaves the words too high
  bg.uri = "pkg:/images/pill_" + height.ToStr() + ".9.png"
  bg.width = total
  bg.height = height
  tx.width = total
  tx.height = height
  tx.horizAlign = "center"
  tx.vertAlign = "center"
  tx.translation = [0, 0]
  return total
end function

' Shows the rolling logo next to a label whenever it says "Loading…"
sub watchLoading(label as object)
  logo = label.GetParent().CreateChild("LoadingLogo")
  logo.label = label
end sub

' ---------- Audiobooks ----------

function bookSpeeds() as object
  return [0.8, 1, 1.25, 1.5, 1.75, 2]
end function

' How fast books read on this TV
function bookSpeed() as dynamic
  for each s in bookSpeeds()
    if speedText(s) = regGet("bookSpeed") then return s
  end for
  return 1
end function

' 1.25 as "1.25" (a float can turn into "1.2500000001")
function speedText(s as dynamic) as string
  n = Int(s * 100 + 0.5)
  t = Int(n / 100).ToStr()
  r = n Mod 100
  if r = 0 then return t
  if r Mod 10 = 0 then return t + "." + Int(r / 10).ToStr()
  return t + "." + pad2(r)
end function

' Something with sound is on (paused counts): a trailer behind the page would cut it off, a Roku plays one thing at a time
function soundOn() as boolean
  return m.global.nowPlaying <> invalid and m.global.nowPlaying.id <> invalid
end function

' The now-playing card sits in the top right corner, from x = 1308 and down to y = 124. A page with words up there names
' those labels here (they start at the left): they get shorter while the card is up. Used in init().
sub roomForCard(ids as object)
  m.cardLabels = []
  for each id in ids
    n = m.top.FindNode(id)
    m.cardLabels.Push({ node: n, width: n.width, x: n.translation[0] })
  end for
  m.global.ObserveField("npUp", "makeRoom")
  makeRoom()
end sub

sub makeRoom()
  for each l in m.cardLabels
    w = l.width
    if m.global.npUp = true and l.x + w > 1280 then w = 1280 - l.x
    l.node.width = w
  end for
end sub

' The same for a line that ends in that corner: it moves to the left of the card
sub makeWay()
  live = m.top.FindNode("live")
  y = live.translation[1]
  if m.global.npUp = true then live.translation = [640, y] else live.translation = [1100, y]
end sub

' A book's tile
sub bookTile(parent as object, x as object, extra = {} as object)
  badge = ""
  if x.done = true then badge = "Finished"
  f = { title: x.title, HDPosterUrl: mediaUrl(x.cover), ShortDescriptionLine1: orEmpty(x.author), sid: x.id, pct: x.pct, badge: badge }
  f.Append(extra)
  item(parent, f)
end sub

' ---------- Photos ----------

' The address of the photo timeline on this TV: Immich when it's on here, or else the photo folders
function photosFeed() as string
  if m.global.immich = "on" then return "/api/tv/immich/page?view=timeline&"
  return "/api/tv/photos/timeline?"
end function

' A picture loaded only to have it ready: the same size and shape as a tile's (SquareItem), so the tile uses this copy
sub aheadPoster(p as object)
  p.loadDisplayMode = "scaleToZoom"
  p.loadWidth = 220
  p.loadHeight = 220
  p.width = 220
  p.height = 220
end sub

' What the photo viewer needs to know about one photo from the server
function photoOf(x as object) as object
  return { full: mediaUrl(x.full), thumb: mediaUrl(x.thumb), file: mediaUrl(x.file), v: x.v = true, name: orEmpty(x.name), t: x.t, wall: x.wall = true, info: orEmpty(x.info) }
end function

' When it was taken. Folder photos have a real time, shown in the TV's time zone; Immich's (wall) is the
' clock where the photo was taken, shown as it is
function takenAt(x as object) as dynamic
  if x.t = invalid then return invalid
  dt = CreateObject("roDateTime")
  dt.FromSeconds(Int(x.t / 1000))
  if x.wall <> true then dt.ToLocalTime()
  return dt
end function

function monthName(dt as object) as string
  names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
  return names[dt.GetMonth() - 1]
end function

' "Jul 4, 2023"
function dayText(x as object) as string
  dt = takenAt(x)
  if dt = invalid then return ""
  return Left(monthName(dt), 3) + " " + dt.GetDayOfMonth().ToStr() + ", " + dt.GetYear().ToStr()
end function

' "JULY 2023"
function monthText(x as object) as string
  dt = takenAt(x)
  if dt = invalid then return ""
  return UCase(monthName(dt)) + " " + dt.GetYear().ToStr()
end function

' "July 4, 2023 at 6:05 PM"
function whenText(x as object) as string
  dt = takenAt(x)
  if dt = invalid then return ""
  h = dt.GetHours()
  ampm = "AM"
  if h >= 12 then ampm = "PM"
  h12 = h Mod 12
  if h12 = 0 then h12 = 12
  return monthName(dt) + " " + dt.GetDayOfMonth().ToStr() + ", " + dt.GetYear().ToStr() + " at " + h12.ToStr() + ":" + pad2(dt.GetMinutes()) + " " + ampm
end function

' The time in milliseconds, the same for screens and the tasks behind them
function nowMs() as longinteger
  d = CreateObject("roDateTime")
  return d.AsSeconds() * 1000& + d.GetMilliseconds()
end function

' An id as words, whether it came as text or a number
function idText(v as dynamic) as string
  if GetInterface(v, "ifString") <> invalid then return v
  if GetInterface(v, "ifInt") <> invalid or GetInterface(v, "ifFloat") <> invalid then return Int(v).ToStr()
  return ""
end function

' ---------- Sleep timer (screens/sleep.brs, and Settings > Sleep timer) ----------

function sleepNow() as integer
  return CreateObject("roDateTime").AsSeconds()
end function

' Seconds until it stops
function sleepLeft() as integer
  if m.global.sleepAt = 0 then return 0
  return m.global.sleepAt - sleepNow()
end function

function sleepMinutes() as integer
  n = Int((sleepLeft() + 59) / 60)
  if n < 1 then n = 1
  return n
end function

function minutesWord(n as integer) as string
  if n = 1 then return "1 minute"
  return n.ToStr() + " minutes"
end function
