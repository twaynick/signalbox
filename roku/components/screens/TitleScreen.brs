sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 80)
  m.top.FindNode("meta").font = fnt("regular", 30)
  m.top.FindNode("state").font = fnt("semibold", 28)
  m.top.FindNode("overview").font = fnt("regular", 30)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("castLabel").font = fnt("mono", 26)
  m.top.FindNode("moreLabel").font = fnt("mono", 26)
  m.top.FindNode("state").color = theme().amber
  m.buttonBox = m.top.FindNode("buttons")
  m.page = m.top.FindNode("page")
  m.cast = m.top.FindNode("cast")
  m.cast.ObserveField("rowItemSelected", "onPerson")
  m.similar = m.top.FindNode("similar")
  m.similar.ObserveField("rowItemSelected", "onSimilar")
  m.btns = []
  m.actions = []
  m.btnIndex = 0
  m.zone = "buttons"
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    load()
  end if
  focusZone(m.zone)
end sub
sub onResumed()
  load() ' it may have been added, or finished downloading
end sub
sub onLeaving()
end sub

sub load()
  apiCall("title", "GET", "/api/tv/title/" + m.top.args.kind + "/" + m.top.args.ext)
end sub

sub handleApi(id as string, r as object)
  if id = "title" then
    showTitle(r)
  else if id = "add" then
    m.adding = false
    if not r.ok then
      showToast("Couldn't add it", errorText(r))
      return
    end if
    req = r.data.request
    if r.data.already = true then
      showToast(req.title + " is already on your Watchlist", "")
    else if req.status = "pending" then
      showToast("Added " + req.title, "Waiting for the admin's OK. Follow it on your Watchlist.")
    else
      showToast("Added " + req.title, "It's on its way. Follow it on your Watchlist.")
    end if
    load()
  else if id = "pick" then
    m.adding = false
    if not r.ok then
      showToast("Couldn't add it", errorText(r))
      return
    end if
    go("ReleasesScreen", { kind: r.data.kind, id: r.data.id.ToStr() })
  else if id = "trailer" then
    if not r.ok then
      showToast("Couldn't get the trailer", errorText(r))
    else if orEmpty(r.data.youtube) = "" then
      showToast("No trailer yet", orEmpty(r.data.why))
    else
      m.youtube = r.data.youtube
      showTrailer()
    end if
  end if
end sub

sub showTitle(r as object)
  status = m.top.FindNode("status")
  if not r.ok then
    if m.data = invalid then status.text = errorText(r)
    if r.status = 404 and m.data = invalid then status.text = "Couldn't open this. If the server is older than 0.64, update it."
    return
  end if
  status.text = ""
  d = r.data
  m.data = d
  if orEmpty(d.trailer) <> "" then m.youtube = d.trailer
  m.top.FindNode("title").text = d.title
  kick = "MOVIE"
  if m.top.args.kind = "show" then kick = "SHOW"
  m.top.FindNode("kicker").text = kick
  bd = m.top.FindNode("backdrop")
  if orEmpty(d.fanart) <> "" then
    bd.uri = mediaUrl(d.fanart)
  else if d.poster <> invalid then
    bd.uri = mediaUrl(d.poster)
  end if
  meta = []
  if d.year <> invalid then meta.Push(d.year.ToStr())
  if kick = "MOVIE" and d.runtime <> invalid and d.runtime > 0 then meta.Push(minutesText(d.runtime * 60))
  if kick = "SHOW" and d.seasons <> invalid and d.seasons > 0 then
    words = d.seasons.ToStr() + " season"
    if d.seasons <> 1 then words = words + "s"
    meta.Push(words)
  end if
  if orEmpty(d.network) <> "" then meta.Push(d.network)
  if orEmpty(d.rating) <> "" then meta.Push(d.rating)
  if d.genres <> invalid and d.genres.Count() > 0 then meta.Push(d.genres.Join(", "))
  m.top.FindNode("meta").text = meta.Join("  ·  ")
  m.top.FindNode("overview").text = orEmpty(d.overview)
  state = "Not in your library yet"
  if d.libraryId <> invalid then state = "Not downloaded yet"
  if d.progress <> invalid then state = d.progress.label
  if d.hasFile = true then state = "In your library"
  m.top.FindNode("state").text = state

  buttons = []
  if d.libraryId <> invalid then
    ' In the library since: its own page has Play, seasons and the rest
    buttons.Push({ text: "Open its page", icon: "play", primary: true, action: "open" })
  else if d.listed = true then
    buttons.Push({ text: "On your Watchlist", icon: "checked", action: "listed" })
  else
    buttons.Push({ text: "Add to Watchlist", icon: "plus", primary: true, action: "add" })
  end if
  buttons.Push({ text: "Trailer", icon: "trailer", action: "trailer" })
  ' Admins: add it without searching and pick a release by hand
  if m.global.canReleases = true then
    if d.libraryId <> invalid then
      buttons.Push({ text: "Find releases", icon: "search", action: "releases" })
    else
      buttons.Push({ text: "Add and pick a release", icon: "search", action: "pick" })
    end if
  end if
  setButtons(buttons)

  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  for each c in d.cast
    item(line, { title: c.name, ShortDescriptionLine1: c.role, HDPosterUrl: mediaUrl(c.photo), pid: orEmpty(c.id) })
  end for
  m.cast.content = root
  m.cast.visible = line.GetChildCount() > 0
  m.top.FindNode("castLabel").visible = m.cast.visible

  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  for each x in d.similar
    sub_ = ""
    if x.year <> invalid then sub_ = x.year.ToStr()
    if x.kind = "show" then sub_ = sub_ + " · Show"
    item(line, { title: x.title, ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl(x.poster), mkind: x.kind, sid: x.id.ToStr(), pct: 0 })
  end for
  m.similar.content = root
  m.similar.visible = line.GetChildCount() > 0
  m.top.FindNode("moreLabel").visible = m.similar.visible
  y = 606
  if m.cast.visible then y = 924
  m.top.FindNode("moreLabel").translation = [140, y]
  m.similar.translation = [132, y + 34]
  if m.top.visible and m.qrBox = invalid then focusZone(m.zone)
end sub

sub setButtons(list as object)
  m.buttonBox.RemoveChildrenIndex(m.buttonBox.GetChildCount(), 0)
  m.btns = []
  m.actions = []
  for each b in list
    n = m.buttonBox.CreateChild("SbButton")
    n.compact = true
    n.icon = b.icon
    n.primary = b.primary = true
    n.text = b.text
    m.btns.Push(n)
    m.actions.Push(b.action)
  end for
  if m.btnIndex >= m.btns.Count() then m.btnIndex = 0
  paintButtons()
end sub

sub paintButtons()
  x = 0
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "buttons" and i = m.btnIndex)
    m.btns[i].translation = [x, 0]
    x = x + m.btns[i].width + 18
  end for
end sub

' ---------- The buttons, the cast and the row under it; the page slides up for the last one ----------

function zones() as object
  out = ["buttons"]
  if m.cast.visible then out.Push("cast")
  if m.similar.visible then out.Push("similar")
  return out
end function

sub focusZone(z as string)
  found = false
  for each x in zones()
    if x = z then found = true
  end for
  if not found then z = "buttons"
  m.zone = z
  m.page.translation = [0, 0]
  if z = "similar" then
    if m.cast.visible then m.page.translation = [0, 640 - m.similar.translation[1]]
    m.similar.SetFocus(true)
  else if z = "cast" then
    m.cast.SetFocus(true)
  else
    m.buttonBox.SetFocus(true) ' a sibling, so a row gives up the arrow keys
  end if
  paintButtons()
end sub

sub stepZone(dir as integer)
  list = zones()
  at = 0
  for i = 0 to list.Count() - 1
    if list[i] = m.zone then at = i
  end for
  at = at + dir
  if at < 0 or at >= list.Count() then return
  focusZone(list[at])
end sub

' Someone in the cast: everything else they're in
sub onPerson()
  x = m.cast.content.GetChild(0).GetChild(m.cast.rowItemSelected[1])
  if x.pid <> "" then go("PersonScreen", { id: x.pid })
end sub

sub onSimilar()
  x = m.similar.content.GetChild(0).GetChild(m.similar.rowItemSelected[1])
  go("DetailsScreen", { kind: x.mkind, id: x.sid })
end sub

sub runAction(a as string)
  kind = m.top.args.kind
  if a = "add" or a = "pick" then
    if m.adding = true then return
    m.adding = true
    body = keepCase(["type", kind, "extId", m.data.extId])
    if a = "add" then
      apiCall("add", "POST", "/api/tv/list", body)
    else
      showToast("Adding " + m.data.title, "Then you can pick a release.")
      apiCall("pick", "POST", "/api/tv/list/pick", body)
    end if
  else if a = "listed" then
    if m.data.progress <> invalid then showToast(m.data.progress.label, orEmpty(m.data.progress.why))
  else if a = "open" then
    go("DetailsScreen", { kind: kind, id: m.data.libraryId.ToStr() }, true)
  else if a = "releases" then
    go("ReleasesScreen", { kind: kind, id: m.data.libraryId.ToStr() })
  else if a = "trailer" then
    if m.youtube <> invalid then
      showTrailer()
    else
      q = ""
      if m.data.tmdbId <> invalid then q = "?tmdb=" + m.data.tmdbId.ToStr()
      apiCall("trailer", "GET", "/api/tv/trailer/" + kind + "/" + m.data.extId.ToStr() + q)
    end if
  end if
end sub

' Roku apps can't open YouTube: the server fetches the trailer once, then it plays here
' (or the panel shows a QR code for the phone if YouTube won't give it)
sub showTrailer()
  if m.qrBox <> invalid or not m.top.visible then return
  m.qrBox = m.top.CreateChild("TrailerQr")
  m.qrBox.title = m.data.title
  m.qrBox.ObserveField("closed", "closeTrailer")
  m.qrBox.ObserveField("ready", "onTrailerReady")
  m.qrBox.video = m.youtube
  m.qrBox.SetFocus(true)
end sub

sub onTrailerReady()
  closeTrailer()
  go("PlayerScreen", { kind: "yt", id: m.youtube, from: 0 })
end sub

sub closeTrailer()
  if m.qrBox = invalid then return
  m.top.RemoveChild(m.qrBox)
  m.qrBox = invalid
  focusZone(m.zone)
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "buttons" then
    if key = "left" or key = "right" then
      move_ = 1
      if key = "left" then move_ = -1
      if m.btnIndex + move_ >= 0 and m.btnIndex + move_ < m.btns.Count() then
        m.btnIndex = m.btnIndex + move_
        paintButtons()
        return true
      end if
      return key = "left" ' right: the now-playing card, when it's there
    else if key = "OK" and m.actions.Count() > 0 then
      m.btns[m.btnIndex].pressed = true
      runAction(m.actions[m.btnIndex])
      return true
    end if
  end if
  if key = "up" then
    stepZone(-1)
    return true
  else if key = "down" then
    stepZone(1)
    return true
  end if
  return false
end function
