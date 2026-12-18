sub init()
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 80)
  m.top.FindNode("meta").font = fnt("regular", 30)
  m.top.FindNode("overview").font = fnt("regular", 30)
  m.top.FindNode("progress").font = fnt("regular", 24)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("rowLabel").font = fnt("mono", 26)
  m.buttonBox = m.top.FindNode("buttons")
  m.seasons = m.top.FindNode("seasons")
  m.seasons.ObserveField("rowItemSelected", "onSeason")
  m.cast = m.top.FindNode("cast")
  m.similar = m.top.FindNode("similar")
  m.similar.ObserveField("rowItemSelected", "onSimilar")
  m.top.FindNode("moreLabel").font = fnt("mono", 26)
  m.page = m.top.FindNode("page")
  m.btns = []
  m.actions = []
  m.btnIndex = 0
  m.zone = "buttons"
end sub

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    load()
  end if
  focusZone(m.zone)
end sub
sub onResumed()
  load() ' what's watched changed
end sub
sub onLeaving()
end sub

sub load()
  apiCall("item", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id)
  if m.subs = invalid then apiCall("subs", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id + "/subtitles")
  if m.similar.content = invalid then apiCall("similar", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id + "/similar")
end sub

function hasItems(r as object) as boolean
  return r.visible and r.content <> invalid and r.content.GetChildCount() > 0 and r.content.GetChild(0).GetChildCount() > 0
end function

function row() as object
  if m.top.args.kind = "show" then return m.seasons
  return m.cast
end function

' Where the focus is: the buttons, the row along the bottom, or More like this (the page slides up for it)
sub focusZone(z as string)
  r = row()
  if z = "similar" and not hasItems(m.similar) then z = "row"
  if z = "row" and not hasItems(r) then
    if hasItems(m.similar) and m.zone <> "similar" then z = "similar" else z = "buttons"
  end if
  m.zone = z
  if z = "similar" then
    m.page.translation = [0, -m.similar.translation[1] + 640]
    m.similar.SetFocus(true)
  else if z = "row" then
    m.page.translation = [0, 0]
    r.SetFocus(true)
  else
    m.page.translation = [0, 0]
    m.buttonBox.SetFocus(true) ' a sibling, so the row gives up the arrow keys
  end if
  paintButtons()
end sub

sub paintButtons()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.zone = "buttons" and i = m.btnIndex)
  end for
end sub

sub setButtons(given as object)
  m.lastButtons = given
  list = []
  list.Append(given)
  if given.Count() > 0 then list.Push({ text: subsText(), action: { subs: true } })
  m.buttonBox.RemoveChildrenIndex(m.buttonBox.GetChildCount(), 0)
  m.btns = []
  m.actions = []
  x = 0
  for each b in list
    n = m.buttonBox.CreateChild("SbButton")
    n.icon = orEmpty(b.icon)
    n.primary = b.DoesExist("primary") and b.primary
    n.text = b.text
    n.translation = [x, 0]
    x = x + n.width + 20
    m.btns.Push(n)
    m.actions.Push(b.action)
  end for
  if m.btnIndex >= m.btns.Count() then m.btnIndex = 0
  paintButtons()
end sub

sub chips(list as object)
  holder = m.top.FindNode("chips")
  holder.RemoveChildrenIndex(holder.GetChildCount(), 0)
  x = 0
  for each c in list
    if c <> invalid and c <> "" then
      g = holder.CreateChild("Group")
      g.translation = [x, 0]
      bg = g.CreateChild("Poster")
      bg.uri = "pkg:/images/pill.9.png"
      bg.blendColor = accent().hex + "26"
      tx = g.CreateChild("Label")
      tx.font = fnt("mono", 22)
      tx.color = theme().cyan
      tx.text = UCase(c)
      tx.translation = [16, 6]
      w = Len(c) * 13 + 34
      bg.width = w
      bg.height = 40
      x = x + w + 12
    end if
  end for
end sub

sub handleApi(id as string, r as object)
  if id = "similar" then
    showSimilar(r)
    return
  end if
  if id = "subs" then
    m.subs = { tracks: [], note: errorText(r) }
    if r.ok and r.data <> invalid then m.subs = r.data
    if m.lastButtons <> invalid then setButtons(m.lastButtons)
    return
  end if
  if id <> "item" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  status.text = ""
  d = r.data
  m.data = d
  isShow = m.top.args.kind = "show"
  m.top.FindNode("title").text = d.title
  bd = m.top.FindNode("backdrop")
  if d.fanart <> invalid and d.fanart <> "" then
    bd.uri = mediaUrl(d.fanart)
  else if d.poster <> invalid then
    bd.uri = mediaUrl(d.poster)
  end if
  meta = []
  if d.year <> invalid then meta.Push(d.year.ToStr())
  if d.runtime <> invalid and d.runtime > 0 then meta.Push(minutesText(d.runtime * 60))
  if d.network <> invalid and d.network <> "" then meta.Push(d.network)
  if d.rating <> invalid and d.rating <> "" then meta.Push(d.rating)
  if d.genres <> invalid and d.genres.Count() > 0 then meta.Push(d.genres.Join(", "))
  m.top.FindNode("meta").text = meta.Join("  ·  ")
  m.top.FindNode("overview").text = d.overview
  track = m.top.FindNode("track")
  fill = m.top.FindNode("fill")
  progress = m.top.FindNode("progress")
  track.visible = false
  fill.visible = false
  progress.text = ""
  buttons = []
  if not isShow then
    m.top.FindNode("kicker").text = "MOVIE"
    list = []
    if d.file <> invalid then
      list.Push(d.file.quality)
      if d.file.play <> invalid and d.file.play.label <> invalid then
        for each part in d.file.play.label.Split(" · ")
          list.Push(part)
        end for
      end if
    end if
    chips(list)
    p = d.progress
    if p <> invalid and p.done <> true and p.pos > 30 then
      buttons.Push({ text: "Resume " + clockText(p.pos), icon: "play", primary: true, action: { kind: "movie", id: d.id.ToStr(), from: -1 } })
      buttons.Push({ text: "Start over", action: { kind: "movie", id: d.id.ToStr(), from: 0 } })
      showProgress(p.pct, p.pct.ToStr() + "% watched  ·  " + minutesText(p.dur - p.pos) + " left")
    else
      buttons.Push({ text: "Play", icon: "play", primary: true, action: { kind: "movie", id: d.id.ToStr(), from: 0 } })
      if p <> invalid and p.done = true then progress.text = "Watched"
    end if
    ' Cast along the bottom
    root = CreateObject("roSGNode", "ContentNode")
    line = root.CreateChild("ContentNode")
    if d.cast <> invalid then
      for each c in d.cast
        item(line, { title: c.name, ShortDescriptionLine1: c.role, HDPosterUrl: mediaUrl(c.photo) })
      end for
    end if
    m.cast.content = root
    m.cast.visible = line.GetChildCount() > 0
    m.seasons.visible = false
    if m.cast.visible then m.top.FindNode("rowLabel").text = "CAST" else m.top.FindNode("rowLabel").text = ""
  else
    m.top.FindNode("kicker").text = "SHOW"
    eps = d.episodes.Count()
    words = eps.ToStr() + " episode"
    if eps <> 1 then words = words + "s"
    chips([d.seasonInfo.Count().ToStr() + " season" + plural(d.seasonInfo.Count()), words])
    ' Play the next episode (or pick up the one in progress)
    for each e in d.episodes
      if e.id = d.next then
        verb = "Play"
        if e.progress <> invalid and e.progress.done <> true and e.progress.pos > 30 then
          verb = "Resume"
          showProgress(e.progress.pct, "S" + e.season.ToStr() + " · E" + e.number.ToStr() + "  ·  " + minutesText(e.progress.dur - e.progress.pos) + " left")
        end if
        buttons.Push({ text: verb + " S" + e.season.ToStr() + " · E" + e.number.ToStr(), icon: "play", primary: true, action: { kind: "episode", id: e.id.ToStr(), from: -1 } })
      end if
    end for
    if d.seasonInfo.Count() > 0 then buttons.Push({ text: "Episodes", action: { season: d.seasonInfo[0].number } })
    root = CreateObject("roSGNode", "ContentNode")
    line = root.CreateChild("ContentNode")
    for each s in d.seasonInfo
      sub_ = s.episodes.ToStr() + " episode" + plural(s.episodes)
      if s.watched = s.episodes and s.episodes > 0 then sub_ = sub_ + " · watched"
      pct = 0
      if s.episodes > 0 then pct = Int(s.watched * 100 / s.episodes)
      item(line, { title: "Season " + s.number.ToStr(), ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl(s.poster), season: s.number, pct: pct })
    end for
    m.seasons.content = root
    m.seasons.visible = line.GetChildCount() > 0
    m.cast.visible = false
    m.top.FindNode("rowLabel").text = "SEASONS"
  end if
  setButtons(buttons)
  placeSimilar()
  if m.top.visible then focusZone(m.zone)
end sub

sub showSimilar(r as object)
  if not r.ok or r.data = invalid or r.data.items = invalid then return
  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  for each x in r.data.items
    sub_ = ""
    if x.year <> invalid then sub_ = x.year.ToStr()
    if x.kind = "show" and x.episodes <> invalid then sub_ = sub_ + " · Show"
    pct = 0
    if x.progress <> invalid and x.progress.done <> true and x.progress.pct <> invalid then pct = x.progress.pct
    item(line, { title: x.title, ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl(x.poster), mkind: x.kind, sid: x.id.ToStr(), pct: pct })
  end for
  m.similar.content = root
  on = line.GetChildCount() > 0
  m.similar.visible = on
  m.top.FindNode("moreLabel").visible = on
  placeSimilar()
end sub

' More like this sits just under whichever row the page has (cast is shorter than seasons)
sub placeSimilar()
  r = row()
  y = 1110
  if r.visible then y = r.translation[1] + r.itemSize[1] + 24 else y = 640
  m.top.FindNode("moreLabel").translation = [140, y]
  m.similar.translation = [132, y + 34]
end sub

sub onSimilar()
  x = m.similar.content.GetChild(0).GetChild(m.similar.rowItemSelected[1])
  go("DetailsScreen", { kind: x.mkind, id: x.sid })
end sub

function plural(n as integer) as string
  if n = 1 then return ""
  return "s"
end function

sub showProgress(pct as integer, text as string)
  m.top.FindNode("track").visible = true
  fill = m.top.FindNode("fill")
  fill.visible = true
  fill.width = Int(420 * pct / 100)
  m.top.FindNode("progress").text = text
end sub

sub runAction(a as object)
  if a.subs = true then
    pickSubs()
  else if a.season <> invalid then
    go("SeasonScreen", { showId: m.top.args.id, season: a.season })
  else
    go("PlayerScreen", { kind: a.kind, id: a.id, from: a.from })
  end if
end sub

sub onSeason()
  s = m.seasons.content.GetChild(0).GetChild(m.seasons.rowItemSelected[1])
  go("SeasonScreen", { showId: m.top.args.id, season: s.season })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "buttons" then
    if key = "left" and m.btnIndex > 0 then
      m.btnIndex = m.btnIndex - 1
      paintButtons()
      return true
    else if key = "right" and m.btnIndex < m.btns.Count() - 1 then
      m.btnIndex = m.btnIndex + 1
      paintButtons()
      return true
    else if key = "OK" and m.actions.Count() > 0 then
      runAction(m.actions[m.btnIndex])
      return true
    else if key = "down" then
      focusZone("row")
      return true
    end if
    return key = "up" or key = "left" or key = "right"
  end if
  if key = "up" then
    if m.zone = "similar" and hasItems(row()) then focusZone("row") else focusZone("buttons")
    return true
  else if key = "down" and m.zone = "row" and hasItems(m.similar) then
    focusZone("similar")
    return true
  end if
  return false
end function

' ---------- Subtitles: which the file has, and which this TV turns on ----------

' The languages to offer (each once, forced-only tracks left out)
function subLangs() as object
  out = []
  seen = {}
  if m.subs = invalid or m.subs.tracks = invalid then return out
  for each t in m.subs.tracks
    if t.forced <> true and not seen.DoesExist(t.language) then
      seen[t.language] = true
      name = t.label
      ' "English · SDH" and the like: the language name is enough here
      cut = Instr(1, name, " ·")
      if cut > 0 then name = Left(name, cut - 1)
      out.Push({ lang: t.language, name: name })
    end if
  end for
  return out
end function

function subsText() as string
  if m.subs = invalid then return "Subtitles"
  langs = subLangs()
  if langs.Count() = 0 then return "No subtitles"
  p = subsPref()
  if p = "off" then return "Subtitles off"
  for each l in langs
    if l.lang = p then return "Subtitles: " + l.name
  end for
  if langs.Count() = 1 then return "Subtitles: " + langs[0].name
  return "Subtitles: " + langs.Count().ToStr()
end function

sub pickSubs()
  langs = subLangs()
  if m.subs = invalid then return
  if langs.Count() = 0 then
    note = "This file has no text subtitles, inside it or next to it."
    if m.subs.note <> invalid and m.subs.note <> "" then note = m.subs.note
    showToast("No subtitles", note)
    return
  end if
  m.subChoices = ["", "off"]
  names = ["Use the TV's caption setting", "Off"]
  for each l in langs
    if m.subChoices.Count() < 8 then
      m.subChoices.Push(l.lang)
      names.Push(l.name)
    end if
  end for
  cur = 0
  for i = 0 to m.subChoices.Count() - 1
    if m.subChoices[i] = subsPref() then cur = i
  end for
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.kicker = "SUBTITLES"
  title = m.data.title
  if m.subs.from <> invalid then title = title + " (" + m.subs.from + ")"
  d.title = title
  d.stacked = true
  d.current = cur
  d.buttons = names
  d.ObserveField("buttonSelected", "onSubsPicked")
  d.ObserveField("closed", "closeSubs")
  m.dialog = d
  d.SetFocus(true)
end sub

sub onSubsPicked()
  regSet("subs", m.subChoices[m.dialog.buttonSelected])
  closeSubs()
  setButtons(m.lastButtons)
end sub

sub closeSubs()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  focusZone("buttons")
end sub
