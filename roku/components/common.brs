' Shared helpers for SignalBox screens: colors, API calls, media addresses and small UI bits.

function theme() as object
  return {
    bg: "0x0A0C10FF", card: "0x111318FF", card2: "0x161A21FF", line: "0x1F2733FF",
    text: "0xC8D6E5FF", muted: "0x8798ADFF", bright: "0xE6EDF5FF", white: "0xFFFFFFFF",
    cyan: "0x00E5FFFF", cyanDim: "0x00E5FF33", amber: "0xFFC230FF", green: "0x00FF9DFF", red: "0xFF5470FF", violet: "0xA78BFAFF"
  }
end function

' State → color, matching the web app's My list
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
