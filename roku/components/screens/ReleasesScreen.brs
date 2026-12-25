' Find releases for an admin on their own TV. The server checks that too; the button only shows for them.
' args: { kind: "movie" | "show", id, season (optional, shows) }
sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  roomForCard(["title"])
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("sub").font = fnt("regular", 32)
  m.top.FindNode("status").font = fnt("regular", 30)
  hint = m.top.FindNode("hint")
  hint.font = fnt("mono", 24)
  hint.text = "OK ON A RELEASE GRABS IT  ·  RESULTS ARE KEPT FOR 5 MINUTES"
  m.buttonBox = m.top.FindNode("buttons")
  m.list = m.top.FindNode("list")
  m.list.ObserveField("itemSelected", "onRelease")
  m.poll = m.top.FindNode("poll")
  m.poll.ObserveField("fire", "pollJob")
  m.btns = []
  m.actions = []
  m.btnIndex = 0
  m.zone = "buttons"
  m.mode = ""
  m.sort = "best"
  m.quality = "all"
  m.ep = invalid
  m.season = invalid
  m.job = invalid
  m.seq = 0
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.info = invalid then
    m.top.FindNode("status").text = "Loading…"
    apiCall("info", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id)
  end if
  focusZone(m.zone)
end sub
sub onResumed()
end sub
sub onLeaving()
  m.poll.control = "stop"
end sub

function isShow() as boolean
  return m.top.args.kind = "show"
end function

' Every season Sonarr knows, with how many episodes are on disk
function seasons() as object
  if m.info = invalid or m.info.admin = invalid or m.info.admin.seasons = invalid then return []
  return m.info.admin.seasons
end function

function seasonEps() as object
  out = []
  if m.info = invalid or m.info.admin = invalid or m.info.admin.episodes = invalid then return out
  for each e in m.info.admin.episodes
    if e.season = m.season then out.Push(e)
  end for
  return out
end function

function epCount() as integer
  for each s in seasons()
    if s.number = m.season and s.want > 0 then return s.want
  end for
  return seasonEps().Count()
end function

function pickedEp() as object
  if m.ep = invalid then return invalid
  for each e in seasonEps()
    if e.id = m.ep then return e
  end for
  return invalid
end function

sub reloadInfo()
  if m.retry <> invalid then m.top.RemoveChild(m.retry)
  m.retry = invalid
  apiCall("info", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id)
end sub

' ---------- Buttons along the top ----------

function modeText() as string
  if m.mode = "packs" then return "Season packs"
  if m.mode = "episodes" then return "Episodes"
  return "All releases"
end function

function sortText() as string
  if m.sort = "size" then return "Smallest first"
  if m.sort = "age" then return "Newest first"
  return "Best first"
end function

function qualityText() as string
  if m.quality = "2160" then return "4K only"
  if m.quality = "1080" then return "1080p only"
  if m.quality = "720" then return "720p only"
  if m.quality = "sd" then return "SD only"
  return "Any quality"
end function

sub makeButtons()
  list = []
  if isShow() then
    if m.season <> invalid then list.Push({ text: "Season " + m.season.ToStr(), action: "season" })
    if pickedEp() <> invalid then
      list.Push({ text: "Episode " + pickedEp().number.ToStr(), action: "episode" })
    else
      list.Push({ text: "Whole season", action: "episode" })
    end if
    if pickedEp() = invalid then list.Push({ text: modeText(), action: "mode" })
  end if
  list.Push({ text: sortText(), action: "sort" })
  list.Push({ text: qualityText(), action: "quality" })
  list.Push({ text: "Search again", action: "again" })
  m.buttonBox.RemoveChildrenIndex(m.buttonBox.GetChildCount(), 0)
  m.btns = []
  m.actions = []
  x = 0
  for each b in list
    n = m.buttonBox.CreateChild("SbButton")
    n.text = b.text
    n.translation = [x, 0]
    x = x + n.width + 20
    m.btns.Push(n)
    m.actions.Push(b.action)
  end for
  if m.btnIndex >= m.btns.Count() then m.btnIndex = m.btns.Count() - 1
  paintButtons()
end sub

sub paintButtons()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "buttons" and i = m.btnIndex)
  end for
end sub

function hasRows() as boolean
  return m.list.content <> invalid and m.list.content.GetChildCount() > 0
end function

sub focusZone(z as string)
  if z = "list" and not hasRows() then z = "buttons"
  m.zone = z
  if z = "list" then m.list.SetFocus(true) else m.buttonBox.SetFocus(true)
  paintButtons()
end sub

sub runButton(a as string)
  if a = "season" then
    pickSeason()
  else if a = "episode" then
    pickEpisode()
  else if a = "mode" then
    if m.mode = "packs" then
      m.mode = "episodes"
    else if m.mode = "episodes" then
      m.mode = "all"
    else
      m.mode = "packs"
    end if
    refilter()
  else if a = "sort" then
    if m.sort = "best" then
      m.sort = "size"
    else if m.sort = "size" then
      m.sort = "age"
    else
      m.sort = "best"
    end if
    refilter()
  else if a = "quality" then
    order = ["all", "2160", "1080", "720", "sd"]
    at = 0
    for i = 0 to order.Count() - 1
      if order[i] = m.quality then at = i
    end for
    m.quality = order[(at + 1) mod order.Count()]
    refilter()
  else if a = "again" then
    search(true)
  end if
end sub

' ---------- Searching ----------

function query() as string
  q = "?eps=" + epCount().ToStr() + "&sort=" + m.sort + "&quality=" + m.quality
  if m.mode <> "" then q = q + "&mode=" + m.mode
  return q
end function

sub search(fresh as boolean)
  m.poll.control = "stop"
  m.seq = m.seq + 1
  m.job = invalid
  m.list.content = CreateObject("roSGNode", "ContentNode")
  e = pickedEp()
  ' A new season or episode opens on what fits it (packs for a season if there are any)
  if e <> invalid then m.mode = "all"
  sub_ = m.top.FindNode("sub")
  if not isShow() then
    sub_.text = "Movie  ·  " + m.app
    body = keepCase(["kind", "movie", "id", m.info.id, "fresh", fresh])
  else if e <> invalid then
    t = "Season " + m.season.ToStr() + "  ·  Episode " + e.number.ToStr()
    if e.title <> invalid and e.title <> "" then t = t + "  ·  " + e.title
    sub_.text = t
    body = keepCase(["kind", "episode", "id", e.id, "fresh", fresh])
  else
    t = "Season " + m.season.ToStr()
    for each s in seasons()
      if s.number = m.season and s.want > 0 then t = t + "  ·  " + s.have.ToStr() + " of " + s.want.ToStr() + " episodes on disk"
    end for
    sub_.text = t
    body = keepCase(["kind", "season", "id", m.info.id, "season", m.season, "fresh", fresh])
  end if
  makeButtons()
  showWait(0, 120)
  apiCall("search" + m.seq.ToStr(), "POST", "/api/tv/releases/search" + query(), body)
end sub

sub pollJob()
  if m.job = invalid or m.busy = true then return
  m.busy = true
  apiCall("job" + m.seq.ToStr(), "GET", "/api/tv/releases/job/" + m.job + query())
end sub

' Filters and sorting: the server already has the results, so this is quick
sub refilter()
  makeButtons()
  if m.job = invalid or m.searching = true then return
  m.seq = m.seq + 1
  apiCall("job" + m.seq.ToStr(), "GET", "/api/tv/releases/job/" + m.job + query())
end sub

sub showWait(elapsed as integer, limit as integer)
  m.searching = true
  st = m.top.FindNode("status")
  st.text = "Asking your indexers through " + m.app + "...  " + elapsed.ToStr() + " s  ·  usually 10 to 90 seconds"
  st.color = theme().muted
  pct = 0
  if limit > 0 then pct = elapsed * 100 / limit
  if pct > 95 then pct = 95
  m.top.FindNode("track").visible = true
  f = m.top.FindNode("fill")
  f.visible = true
  f.color = theme().cyan
  f.width = Int(600 * pct / 100)
end sub

sub handleApi(id as string, r as object)
  if id = "info" then
    if not r.ok then
      m.top.FindNode("status").text = errorText(r)
      return
    end if
    m.info = r.data
    m.app = "Radarr"
    if isShow() then m.app = "Sonarr"
    m.top.FindNode("kicker").text = "FIND RELEASES  ·  " + UCase(m.app)
    m.top.FindNode("title").text = m.info.title
    if isShow() then
      list = seasons()
      if list.Count() = 0 then
        ' A show added a moment ago: Sonarr can take a few seconds to list its seasons
        if m.infoTries = invalid then m.infoTries = 0
        m.infoTries = m.infoTries + 1
        if m.infoTries <= 5 then
          m.top.FindNode("status").text = "Sonarr is still reading this show..."
          m.info = invalid
          m.retry = m.top.CreateChild("Timer")
          m.retry.duration = 3
          m.retry.ObserveField("fire", "reloadInfo")
          m.retry.control = "start"
          return
        end if
        m.top.FindNode("status").text = "Sonarr doesn't list any seasons for this show yet."
        makeButtons()
        return
      end if
      want = m.top.args.season
      for each s in list
        if want <> invalid and s.number = want then m.season = s.number
      end for
      if m.season = invalid then
        for each s in list
          if m.season = invalid and s.want > s.have then m.season = s.number
        end for
      end if
      if m.season = invalid then m.season = list[0].number
      ' Opened from an episode's page: just that one
      if m.top.args.ep <> invalid then m.ep = m.top.args.ep
    end if
    search(false)
    return
  end if
  if id = "grab" then
    m.grabbing = false
    if not r.ok then
      showToast("Couldn't grab it", errorText(r))
      return
    end if
    showToast(r.data.message, "It shows in Downloads in a moment.")
    if m.grabNode <> invalid then m.grabNode.grabbed = true
    return
  end if
  ' Answers for an older search or filter are ignored
  if id <> "search" + m.seq.ToStr() and id <> "job" + m.seq.ToStr() then
    if Left(id, 3) = "job" then m.busy = false
    return
  end if
  m.busy = false
  st = m.top.FindNode("status")
  if not r.ok then
    m.poll.control = "stop"
    m.searching = false
    hideBar()
    st.text = errorText(r) + "  Use Search again to try again."
    st.color = theme().red
    return
  end if
  d = r.data
  m.job = d.job
  if d.status = "searching" then
    showWait(d.elapsed, d.timeout)
    m.poll.control = "start"
    return
  end if
  m.poll.control = "stop"
  m.searching = false
  hideBar()
  if d.status = "failed" then
    st.text = orEmpty(d.error) + "  Use Search again to try again."
    st.color = theme().red
    return
  end if
  paint(d)
end sub

sub hideBar()
  m.top.FindNode("track").visible = false
  m.top.FindNode("fill").visible = false
end sub

function plural(n as integer, word as string) as string
  if n = 1 then return "1 " + word
  return n.ToStr() + " " + word + "s"
end function

sub paint(d as object)
  if d.mode <> invalid then m.mode = d.mode
  makeButtons()
  st = m.top.FindNode("status")
  st.color = theme().muted
  parts = [plural(d.total, "release")]
  if isShow() and pickedEp() = invalid then parts.Push(plural(d.packs, "season pack"))
  if d.matching > d.shown then
    parts.Push("showing the first " + d.shown.ToStr() + " of " + d.matching.ToStr())
  else if d.matching < d.total then
    parts.Push("showing " + d.matching.ToStr())
  end if
  root = CreateObject("roSGNode", "ContentNode")
  for each x in d.rows
    item(root, { title: x.title, size: x.size, perEp: orEmpty(x.perEp), facts: x.facts, why: x.why, rejected: x.rejected, grabbed: x.grabbed, guid: x.guid, indexerId: x.indexerId })
  end for
  m.list.content = root
  if d.total = 0 then
    what = "movie"
    if isShow() then what = "season"
    if pickedEp() <> invalid then what = "episode"
    st.text = "Your indexers have nothing for this " + what + " right now. Try again later, or check your indexers in " + m.app + "."
  else if d.rows.Count() = 0 then
    if m.mode = "packs" and d.packs = 0 then
      st.text = "No season packs yet. Switch to Episodes, or pick one episode. Packs usually show up once a season has finished airing."
    else
      st.text = parts.Join("  ·  ") + "  ·  nothing matches these filters"
    end if
  else
    st.text = parts.Join("  ·  ")
  end if
  if m.zone = "list" and not hasRows() then focusZone("buttons")
  if m.zone = "list" then m.list.jumpToItem = 0
end sub

' ---------- Picking a season or an episode ----------

sub pickSeason()
  names = []
  cur = 0
  list = seasons()
  for i = 0 to list.Count() - 1
    s = list[i]
    t = "Season " + s.number.ToStr()
    if s.want > 0 then t = t + "  ·  " + s.have.ToStr() + " of " + s.want.ToStr() + " on disk"
    names.Push(t)
    if s.number = m.season then cur = i
  end for
  m.picking = "season"
  openPicker("PICK A SEASON", m.info.title, names, cur)
end sub

sub pickEpisode()
  names = ["Whole season"]
  cur = 0
  eps = seasonEps()
  for i = 0 to eps.Count() - 1
    e = eps[i]
    t = "Episode " + e.number.ToStr()
    if e.title <> invalid and e.title <> "" then t = t + "  ·  " + e.title
    if e.hasFile = true then
      t = t + "  (on disk)"
    else if e.aired = true then
      t = t + "  (missing)"
    else
      t = t + "  (not out yet)"
    end if
    names.Push(t)
    if e.id = m.ep then cur = i + 1
  end for
  m.picking = "episode"
  openPicker("SEARCH ONE EPISODE", "Season " + m.season.ToStr(), names, cur)
end sub

sub openPicker(kicker as string, title as string, names as object, cur as integer)
  p = m.top.CreateChild("SbPicker")
  paintAccent(p)
  p.kicker = kicker
  p.title = title
  p.items = names
  p.current = cur
  p.ObserveField("selected", "onPicked")
  p.ObserveField("closed", "closePicker")
  m.picker = p
  p.takeFocus = true
end sub

sub onPicked()
  i = m.picker.selected
  what = m.picking
  closePicker()
  if what = "season" then
    s = seasons()[i]
    if s.number = m.season then return
    m.season = s.number
    m.ep = invalid
    m.mode = ""
    search(false)
  else
    if i = 0 then
      if m.ep = invalid then return
      m.ep = invalid
      m.mode = ""
    else
      e = seasonEps()[i - 1]
      if e.id = m.ep then return
      m.ep = e.id
    end if
    search(false)
  end if
end sub

sub closePicker()
  if m.picker = invalid then return
  m.top.RemoveChild(m.picker)
  m.picker = invalid
  focusZone("buttons")
end sub

' ---------- Grabbing one ----------

sub onRelease()
  x = m.list.content.GetChild(m.list.itemSelected)
  if x.grabbed = true then
    showToast("Already grabbed", "It's in Downloads.")
    return
  end if
  m.pick = x
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.kicker = "GRAB THIS RELEASE"
  d.title = x.size + "  ·  " + m.info.title
  if x.rejected = true then
    d.message = x.title + ". " + x.why + "."
    d.buttons = ["Grab anyway", "Cancel"]
  else
    d.message = x.title
    d.buttons = ["Grab it", "Cancel"]
  end if
  d.ObserveField("buttonSelected", "onGrabChoice")
  d.ObserveField("closed", "closeDialog")
  m.dialog = d
  d.SetFocus(true)
end sub

sub onGrabChoice()
  choice = m.dialog.buttonSelected
  closeDialog()
  if choice <> 0 or m.grabbing = true or m.job = invalid then return
  m.grabbing = true
  m.grabNode = m.pick
  apiCall("grab", "POST", "/api/tv/releases/grab", keepCase(["job", m.job, "guid", m.pick.guid, "indexerId", m.pick.indexerId]))
end sub

sub closeDialog()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  focusZone("list")
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "buttons" then
    if key = "left" and m.btnIndex > 0 then
      m.btnIndex = m.btnIndex - 1
      paintButtons()
    else if key = "right" and m.btnIndex < m.btns.Count() - 1 then
      m.btnIndex = m.btnIndex + 1
      paintButtons()
    else if key = "OK" and m.actions.Count() > 0 then
      runButton(m.actions[m.btnIndex])
    else if key = "down" then
      focusZone("list")
    else
      return key = "left" ' up and right: the now-playing card, when it's there
    end if
    return true
  end if
  if key = "up" and m.list.itemFocused = 0 then
    focusZone("buttons")
    return true
  end if
  return false
end function
