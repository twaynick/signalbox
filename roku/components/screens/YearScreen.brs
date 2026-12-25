sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  roomForCard(["name"])
  paintAccent(m.top)
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("name").font = fnt("bold", 60)
  m.top.FindNode("big").font = fnt("bold", 100)
  m.top.FindNode("unit").font = fnt("semibold", 34)
  m.top.FindNode("counts").font = fnt("semibold", 28)
  m.top.FindNode("more").font = fnt("regular", 26)
  m.top.FindNode("note").font = fnt("regular", 26)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.rows = m.top.FindNode("rows")
  m.rows.rowLabelFont = fnt("mono", 26)
  m.rows.ObserveField("rowItemSelected", "onSelect")
  m.years = []
  m.btns = []
  m.yearIndex = 0
  m.zone = "rows"
  m.want = ""
  m.tries = 0
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.data = invalid then load("")
  takeIt()
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

' The remote goes to the posters, or to the year buttons above them (this screen draws those itself)
sub takeIt()
  if m.zone = "rows" and m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then
    m.rows.SetFocus(true)
  else
    m.top.FindNode("years").SetFocus(true)
  end if
  paintButtons()
end sub

sub paintButtons()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "years" and i = m.yearIndex)
  end for
end sub

sub load(year as string)
  m.top.FindNode("status").text = "Loading…"
  m.want = year
  m.tries = 0
  ask(year)
end sub

sub ask(year as string)
  path = "/api/tv/year"
  if year <> "" then path = path + "?year=" + year
  apiCall("year", "GET", path)
end sub

sub handleApi(_id as string, r as object)
  status = m.top.FindNode("status")
  if not r.ok or r.data = invalid then
    if m.tries > 0 then return ' the first answer is still on screen
    status.text = errorText(r)
    if r.status = 404 then status.text = "This needs SignalBox 0.98 or newer on the server."
    return
  end if
  d = r.data
  if m.want <> "" and m.want <> d.year.ToStr() then return ' they've picked another year since
  waiting = (d.pending = true)
  ' A long history in Plex or Jellyfin takes a while to read: ask again until it's all there
  if waiting and m.tries < 60 then
    m.tries = m.tries + 1
    ask(d.year.ToStr())
    if m.tries > 1 then return
  end if
  m.data = d
  status.text = ""
  m.top.FindNode("kicker").visible = true
  name = "Your " + d.year.ToStr()
  if d.final <> true then name = name + " so far"
  m.top.FindNode("name").text = name

  big = m.top.FindNode("big")
  unit = m.top.FindNode("unit")
  if d.plays > 0 then
    if d.sec < 3600 then
      n = Int(d.sec / 60 + 0.5)
      word = "minute"
    else if d.sec < 36000 then
      n = d.hours
      word = "hour"
    else
      n = Int(d.sec / 3600 + 0.5)
      word = "hour"
    end if
    big.text = tenths(n)
    if n <> 1 then word = word + "s"
    unit.text = word + " watched"
    unit.translation = [140 + big.localBoundingRect().width + 24, 234]
    m.top.FindNode("counts").text = some(d.movies, "movie") + " finished  ·  " + some(d.episodes, "episode") + " finished  ·  " + some(d.shows, "show")
  else
    big.text = ""
    unit.text = ""
    m.top.FindNode("counts").text = ""
    if d.final = true then
      status.text = "Nothing counted in " + d.year.ToStr() + "."
    else
      status.text = "Nothing here yet. Play a movie or an episode and it'll show up here."
    end if
  end if

  ' Only what there's enough of the year for
  more = []
  added = ""
  if d.added.movies > 0 then added = some(d.added.movies, "movie")
  if d.added.shows > 0 then
    if added <> "" then added = added + " and "
    added = added + some(d.added.shows, "show")
  end if
  if added <> "" then more.Push("Added to the library: " + added)
  if d.day <> invalid then more.Push("Biggest day: " + d.day.date + ", " + timeText(d.day.sec))
  if d.streak > 0 then more.Push("Longest streak: " + d.streak.ToStr() + " days in a row")
  if d.screen <> invalid then more.Push("Mostly on: " + d.screen)
  y = 342
  if more.Count() > 0 then y = 382
  m.top.FindNode("more").text = more.Join("  ·  ")
  note = m.top.FindNode("note")
  note.text = d.note
  if waiting then note.text = "Still reading your history from Plex and Jellyfin…"
  if d.plays = 0 then y = 200
  note.translation = [140, y]
  if note.text <> "" then y = y + note.boundingRect().height + 10

  drawYears(d)
  if m.btns.Count() > 0 then
    m.top.FindNode("years").translation = [140, y + 14]
    y = y + 100
  end if
  if y < 380 then y = 380
  status.translation = [140, y + 30]

  root = CreateObject("roSGNode", "ContentNode")
  addRow(root, "TOP SHOWS", d.topShows)
  addRow(root, "TOP MOVIES", d.topMovies)
  m.rows.translation = [132, y + 24]
  m.rows.content = root
  if root.GetChildCount() = 0 then m.zone = "years"
  if mayFocus() then takeIt()
end sub

' A button per year, once there's more than one
sub drawYears(d as object)
  if m.btns.Count() > 0 or d.years.Count() < 2 then return
  x = 0
  for each y in d.years
    b = m.top.FindNode("years").CreateChild("SbButton")
    b.text = y.ToStr()
    b.translation = [x, 0]
    x = x + b.width + 20
    if y = d.year then m.yearIndex = m.btns.Count()
    m.btns.Push(b)
    m.years.Push(y)
  end for
end sub

function some(n as integer, word as string) as string
  if n = 1 then return "1 " + word
  return n.ToStr() + " " + word + "s"
end function

' 4.3 as "4.3" (a float can turn into "4.3000001"), 12 as "12"
function tenths(n as dynamic) as string
  t = Int(n * 10 + 0.5)
  s = Int(t / 10).ToStr()
  if t Mod 10 > 0 then s = s + "." + (t Mod 10).ToStr()
  return s
end function

function timeText(sec as integer) as string
  if sec < 36000 then return minutesText(sec)
  return Int(sec / 3600 + 0.5).ToStr() + " h"
end function

sub addRow(root as object, title as string, list as object)
  if list.Count() = 0 then return
  line = root.CreateChild("ContentNode")
  line.title = title
  for each x in list
    words = timeText(x.sec)
    if x.kind = "show" and x.count > 0 then words = some(x.count, "episode") + " · " + words
    if x.kind = "movie" and x.count > 1 then words = x.count.ToStr() + " times · " + words
    if x.kind = "movie" and x.count = 0 then words = "Not finished · " + words
    item(line, { title: x.title, ShortDescriptionLine1: words, HDPosterUrl: mediaUrl(x.poster), mkind: x.kind, lib: orEmpty(x.id), badge: "", badgeColor: theme().amber, pct: 0 })
  end for
end sub

sub onSelect()
  f = m.rows.rowItemSelected
  x = m.rows.content.GetChild(f[0]).GetChild(f[1])
  if x.lib <> "" then
    go("DetailsScreen", { kind: x.mkind, id: x.lib })
  else
    showToast(x.title, "It isn't in the library anymore")
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press or m.btns.Count() = 0 then return false
  if m.zone = "rows" then
    if key <> "up" then return false
    m.zone = "years"
  else if key = "down" then
    if m.rows.content = invalid or m.rows.content.GetChildCount() = 0 then return true
    m.zone = "rows"
  else if key = "left" and m.yearIndex > 0 then
    m.yearIndex = m.yearIndex - 1
  else if key = "right" and m.yearIndex < m.btns.Count() - 1 then
    m.yearIndex = m.yearIndex + 1
  else if key = "OK" then
    if m.years[m.yearIndex] <> m.data.year then load(m.years[m.yearIndex].ToStr())
    return true
  else
    return false
  end if
  takeIt()
  return true
end function
