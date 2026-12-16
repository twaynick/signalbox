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
end sub

function row() as object
  if m.top.args.kind = "show" then return m.seasons
  return m.cast
end function

' Where the focus is: the buttons, or the row along the bottom
sub focusZone(z as string)
  r = row()
  if z = "row" and r.visible and r.content <> invalid and r.content.GetChildCount() > 0 and r.content.GetChild(0).GetChildCount() > 0 then
    m.zone = "row"
    r.SetFocus(true)
  else
    m.zone = "buttons"
    m.top.SetFocus(true)
  end if
  paintButtons()
end sub

sub paintButtons()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.zone = "buttons" and i = m.btnIndex)
  end for
end sub

sub setButtons(list as object)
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
      bg.blendColor = "0x00E5FF26"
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
  if m.top.visible then focusZone(m.zone)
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
  if a.season <> invalid then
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
    focusZone("buttons")
    return true
  end if
  return false
end function
