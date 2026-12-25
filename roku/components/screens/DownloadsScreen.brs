' Downloads for an admin on their own TV. The server checks that too; this screen is only in their menu.
sub init()
  m.global.ObserveField("npUp", "makeWay")
  makeWay()
  m.top.FindNode("title").font = fnt("bold", 72)
  m.top.FindNode("live").font = fnt("mono", 26)
  m.top.FindNode("live").text = "UPDATES LIVE"
  m.top.FindNode("speed").font = fnt("bold", 56)
  m.top.FindNode("sum").font = fnt("regular", 30)
  m.top.FindNode("empty").font = fnt("regular", 34)
  hint = m.top.FindNode("hint")
  hint.font = fnt("mono", 24)
  hint.text = "OK: PAUSE OR REMOVE ONE   ·   PLAY/PAUSE: EVERYTHING"
  m.buttons = m.top.FindNode("buttons")
  m.buttons.textFont = fnt("mono", 26)
  m.buttons.focusedTextFont = fnt("mono", 26)
  m.buttons.buttons = ["PAUSE ALL"]
  m.buttons.visible = false
  m.buttons.ObserveField("buttonSelected", "onButton")
  m.list = m.top.FindNode("list")
  m.list.ObserveField("itemSelected", "onSelect")
  m.refresh = m.top.FindNode("refresh")
  m.refresh.ObserveField("fire", "load")
  m.paused = false
  m.busy = false
  m.byId = {}
  m.dialog = invalid
end sub

sub onTakeFocus()
  if m.loaded <> true then
    m.loaded = true
    load()
    m.refresh.control = "start"
  end if
  focusBest()
end sub
sub onResumed()
  load()
  m.refresh.control = "start"
end sub
sub onLeaving()
  m.refresh.control = "stop"
end sub

sub focusBest()
  if m.dialog <> invalid then return
  if m.list.content <> invalid and m.list.content.GetChildCount() > 0 then
    m.list.SetFocus(true)
  else if m.buttons.visible then
    m.buttons.SetFocus(true)
  else
    m.top.SetFocus(true)
  end if
end sub

sub load()
  if not m.top.visible or m.busy or m.dialog <> invalid then return
  apiCall("downloads", "GET", "/api/tv/downloads")
end sub

sub togglePause()
  if m.busy or not m.buttons.visible then return
  m.busy = true
  if m.paused then
    apiCall("set", "POST", "/api/tv/downloads/resume", {})
  else
    apiCall("set", "POST", "/api/tv/downloads/pause", {})
  end if
end sub

sub onButton()
  togglePause()
end sub

sub handleApi(id as string, r as object)
  if id = "one" then
    m.busy = false
    if not r.ok then
      showToast("Couldn't do that", errorText(r))
      return
    end if
    showToast(r.data.message, r.data.name)
    paint(r.data)
    return
  end if
  if id = "set" then
    m.busy = false
    if not r.ok then
      showToast("Couldn't do that", errorText(r))
      return
    end if
    if r.data.paused then showToast("Downloads paused", "Press Play/Pause again to resume") else showToast("Downloads resumed", "")
    paint(r.data)
    return
  end if
  if id <> "downloads" then return
  if not r.ok then
    m.top.FindNode("speed").text = ""
    m.top.FindNode("sum").text = ""
    m.top.FindNode("empty").text = errorText(r)
    m.refresh.control = "stop"
    return
  end if
  ' Not while a question is up: the list would be redrawn under it
  if m.dialog <> invalid or m.busy then return
  paint(r.data)
end sub

sub paint(d as object)
  m.paused = d.paused = true
  empty = m.top.FindNode("empty")
  if d.configured <> true then
    m.buttons.visible = false
    m.top.FindNode("speed").text = ""
    m.top.FindNode("sum").text = ""
    empty.text = "No download client is connected yet. Connect SABnzbd, qBittorrent or another one in Settings > Services on the web."
    m.list.content = CreateObject("roSGNode", "ContentNode")
    if mayFocus() then focusBest()
    return
  end if
  m.buttons.visible = true
  if m.paused then m.buttons.buttons = ["RESUME ALL"] else m.buttons.buttons = ["PAUSE ALL"]
  sp = m.top.FindNode("speed")
  if m.paused then
    sp.text = "Paused"
    sp.color = theme().amber
  else
    sp.text = dlRate(d.speedBps)
    sp.color = theme().cyan
  end if
  parts = []
  if d.items.Count() > 0 then parts.Push(d.items.Count().ToStr() + " in the queue")
  if d.secondsLeft <> invalid and not m.paused then parts.Push(dlDuration(d.secondsLeft) + " left")
  if d.leftBytes <> invalid and d.leftBytes > 0 then parts.Push(dlSize(d.leftBytes) + " to go")
  if d.freeBytes <> invalid then parts.Push(dlSize(d.freeBytes) + " free")
  names = []
  for each c in d.clients
    names.Push(c.name)
  end for
  if names.Count() > 3 then
    parts.Push(names.Count().ToStr() + " clients")
  else if names.Count() > 0 then
    parts.Push(names.Join(", "))
  end if
  m.top.FindNode("sum").text = parts.Join("  ·  ")

  rows = []
  m.byId = {}
  for each x in d.items
    m.byId[x.id] = x
    why = ""
    if x.state = "downloading" then
      bits = []
      if x.speedBps > 0 then bits.Push(dlRate(x.speedBps))
      if x.secondsLeft <> invalid then bits.Push(dlDuration(x.secondsLeft) + " left")
      if x.leftBytes > 0 then bits.Push(dlSize(x.leftBytes) + " to go")
      why = bits.Join("  ·  ")
    end if
    rows.Push({ title: x.title, rid: x.id, label: x.label, state: x.state, pct: x.pct, why: why, noArt: true })
  end for
  for each x in d.after
    rows.Push({ title: x.title, rid: "after:" + x.title, label: x.label, state: x.state, pct: x.pct, why: orEmpty(x.why), noArt: true })
  end for

  root = m.list.content
  same = root <> invalid and root.GetChildCount() = rows.Count()
  if same then
    for i = 0 to rows.Count() - 1
      if root.GetChild(i).rid <> rows[i].rid then same = false
    end for
  end if
  if same then
    ' Update in place so the focus doesn't jump
    for i = 0 to rows.Count() - 1
      n = root.GetChild(i)
      n.label = rows[i].label
      n.state = rows[i].state
      n.pct = rows[i].pct
      n.why = rows[i].why
    end for
  else
    root = CreateObject("roSGNode", "ContentNode")
    for each x in rows
      item(root, x)
    end for
    at = m.list.itemFocused
    m.list.content = root
    if at > 0 and rows.Count() > 0 then
      if at > rows.Count() - 1 then at = rows.Count() - 1
      m.list.jumpToItem = at
    end if
  end if
  if rows.Count() = 0 then
    empty.text = "Nothing downloading right now."
  else
    empty.text = ""
  end if
  if errorsOf(d) <> "" then showToast("A download client didn't answer", errorsOf(d))
  if mayFocus() and not m.list.HasFocus() and not m.buttons.HasFocus() then focusBest()
end sub

function errorsOf(d as object) as string
  if d.errors = invalid or d.errors.Count() = 0 then return ""
  ' Say it once, not every three seconds
  text = d.errors.Join(". ")
  if m.lastErrors = text then return ""
  m.lastErrors = text
  return text
end function

sub onSelect()
  x = m.list.content.GetChild(m.list.itemSelected)
  if x = invalid or m.busy then return
  d = m.byId[x.rid]
  if d <> invalid and d.can <> invalid and d.can.Count() > 0 then
    manage(d)
    return
  end if
  if x.why <> "" then showToast(x.title, x.why) else showToast(x.title, x.label)
end sub

' ---------- One download: pause it, move it up, remove it ----------

sub manage(d as object)
  m.one = d
  m.acts = []
  names = []
  words = [["pause", "Pause"], ["resume", "Resume"], ["top", "Move to the top"], ["remove", "Remove"], ["replace", "Remove and find another"]]
  for each w in words
    for each c in d.can
      if c = w[0] then
        m.acts.Push(w[0])
        names.Push(w[1])
      end if
    end for
  end for
  names.Push("Cancel")
  openDialog("DOWNLOAD", d.title, "", names, true, "onAct")
end sub

sub onAct()
  i = m.dialog.buttonSelected
  closeDialog()
  if i < 0 or i >= m.acts.Count() then return
  m.act = m.acts[i]
  if m.act <> "remove" and m.act <> "replace" then
    sendAct()
    return
  end if
  text = "What's already downloaded is deleted too."
  if m.one.client = "rtorrent" then text = "What's already downloaded stays on the disk."
  if m.one.by <> invalid and m.one.by <> "" then
    if m.act = "replace" then
      text = m.one.by + " blocks this release and looks for a different one."
    else
      text = text + " " + m.one.by + " may download it again later, because it's still wanted there."
    end if
  end if
  openDialog("REMOVE THIS DOWNLOAD?", m.one.title, text, ["Remove", "Keep it"], false, "onSure")
end sub

sub onSure()
  i = m.dialog.buttonSelected
  closeDialog()
  if i = 0 then sendAct()
end sub

sub sendAct()
  if m.busy then return
  m.busy = true
  apiCall("one", "POST", "/api/tv/downloads/item", keepCase(["id", m.one.id, "act", m.act]))
end sub

sub openDialog(kicker as string, title as string, message as string, buttons as object, stacked as boolean, handler as string)
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.kicker = kicker
  d.title = title
  d.message = message
  d.stacked = stacked
  d.buttons = buttons
  d.ObserveField("buttonSelected", handler)
  d.ObserveField("closed", "closeDialog")
  m.dialog = d
  m.top.asking = true
  d.SetFocus(true)
end sub

sub closeDialog()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  m.top.asking = false
  focusBest()
end sub

function dlRate(bps as dynamic) as string
  if bps = invalid or bps <= 0 then return "Idle"
  return dlSize(bps) + "/s"
end function

function dlSize(n as dynamic) as string
  if n = invalid then return ""
  v = n * 1.0
  units = ["B", "KB", "MB", "GB", "TB", "PB"]
  i = 0
  while v >= 1000 and i < units.Count() - 1
    v = v / 1000
    i = i + 1
  end while
  if i = 0 then return Int(v).ToStr() + " B"
  if v < 10 then return (Int(v * 10 + 0.5) / 10).ToStr() + " " + units[i]
  return Int(v + 0.5).ToStr() + " " + units[i]
end function

function dlDuration(s as dynamic) as string
  if s = invalid then return ""
  s = Int(s)
  if s < 60 then return "under a minute"
  mins = Int(s / 60)
  if mins < 60 then return mins.ToStr() + " min"
  h = Int(mins / 60)
  r = mins - h * 60
  if h >= 48 then return Int(h / 24).ToStr() + " days"
  if r = 0 then return h.ToStr() + " h"
  return h.ToStr() + " h " + r.ToStr() + " min"
end function

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "play" then
    togglePause()
    return true
  end if
  if key = "up" and m.list.HasFocus() and m.list.itemFocused = 0 and m.buttons.visible then
    m.buttons.SetFocus(true)
    return true
  end if
  if key = "down" and m.buttons.HasFocus() and m.list.content <> invalid and m.list.content.GetChildCount() > 0 then
    m.list.SetFocus(true)
    return true
  end if
  return false
end function
