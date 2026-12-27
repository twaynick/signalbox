sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("note").font = fnt("regular", 28)
  m.top.FindNode("status").font = fnt("regular", 32)
  m.usual = m.top.FindNode("usual")
  m.rows = [] ' { id, name, on }, top to bottom
  m.lines = []
  m.row = 0 ' the line with the focus; one past the last is the button under them
  m.col = 0 ' 0 Shown/Hidden, 1 Up, 2 Down
  m.unsaved = invalid
  m.leaveAfter = false
  m.global.ObserveField("menuOpen", "paint") ' nothing here is lit while they're on the now-playing card
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  m.top.SetFocus(true)
  if m.asked = true then return
  m.asked = true
  load()
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub load()
  m.top.FindNode("status").text = "Loading…"
  apiCall("rows", "GET", "/api/tv/rows")
end sub

sub handleApi(id as string, r as object)
  if id = "rows" then
    status = m.top.FindNode("status")
    if not r.ok then
      status.text = errorText(r)
      if r.status = 404 then status.text = "SignalBox on your server is older than this app. Update it to choose your Home rows."
      return
    end if
    status.text = ""
    m.rows = r.data.rows
    build()
  else if id = "save" then
    if not r.ok then
      showToast("Couldn't save your rows", errorText(r), "bad")
      m.unsaved = invalid
      if m.leaveAfter then go("back") else load()
    else if m.unsaved <> invalid then
      send()
    else if m.leaveAfter then
      go("back")
    else if m.wantUsual = true then
      m.rows = r.data.rows
      build()
    end if
  end if
end sub

' One save at a time, and then the newest one: two at once could land in the wrong order
sub save(body as object)
  m.unsaved = body
  m.wantUsual = (body.reset = true)
  if not waitingFor("save") then send()
end sub

sub send()
  body = m.unsaved
  m.unsaved = invalid
  apiCall("save", "POST", "/api/tv/rows", body)
end sub

sub saveRows()
  order = []
  off = []
  for each x in m.rows
    order.Push(x.id)
    if not x.on then off.Push(x.id)
  end for
  save({ order: order, off: off })
end sub

sub build()
  box_ = m.top.FindNode("lines")
  box_.RemoveChildrenIndex(box_.GetChildCount(), 0)
  m.lines = []
  t = theme()
  ' Seven or eight lines fit at full height; more of them move closer together
  gap = 92
  if m.rows.Count() * gap > 700 then gap = Int(700 / m.rows.Count())
  for i = 0 to m.rows.Count() - 1
    g = box_.CreateChild("Group")
    g.translation = [0, i * gap]
    name = lbl(g, "", "semibold", 34, t.bright, 8, 0, 700)
    name.height = 80
    name.vertAlign = "center"
    btns = []
    x = 740
    for each w in [220, 160, 160]
      b = g.CreateChild("SbButton")
      b.minWidth = w
      b.translation = [x, 0]
      x = x + w + 20
      btns.Push(b)
    end for
    btns[1].text = "Up"
    btns[2].text = "Down"
    m.lines.Push({ name: name, btns: btns })
  end for
  panel = m.top.FindNode("panel")
  panel.height = m.rows.Count() * gap - (gap - 80) + 36
  panel.visible = true
  m.usual.translation = [180, 200 + panel.height + 20]
  m.usual.visible = true
  if m.row > m.rows.Count() then m.row = 0
  paint()
end sub

' Up on the first line and Down on the last do nothing, so they're dimmed and skipped
function canUse(row as integer, col as integer) as boolean
  if col = 1 then return row > 0
  if col = 2 then return row < m.rows.Count() - 1
  return true
end function

sub paint()
  t = theme()
  here = m.global.menuOpen <> true
  for i = 0 to m.lines.Count() - 1
    line = m.lines[i]
    x = m.rows[i]
    line.name.text = x.name
    line.name.color = t.muted
    if x.on then line.name.color = t.bright
    line.btns[0].text = "Hidden"
    if x.on then line.btns[0].text = "Shown"
    line.btns[0].primary = x.on
    for c = 0 to 2
      line.btns[c].opacity = 0.3
      if canUse(i, c) then line.btns[c].opacity = 1
      line.btns[c].focused = (here and i = m.row and c = m.col)
    end for
  end for
  m.usual.focused = (here and m.row = m.rows.Count())
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  ' Back while the last change is still being saved: wait for that, or it could be lost with this page
  if m.leaveAfter then return true
  if key = "back" and waitingFor("save") then
    m.leaveAfter = true
    return true
  end if
  if m.lines.Count() = 0 then return false
  last = m.rows.Count()
  if key = "up" or key = "down" then
    if key = "up" and m.row = 0 then return false
    if key = "down" and m.row = last then return true
    if key = "up" then m.row = m.row - 1 else m.row = m.row + 1
    ' Stay in the same column where it can be used
    if m.row < last and not canUse(m.row, m.col) then m.col = 3 - m.col
  else if key = "left" then
    if m.row = last or m.col = 0 then return false
    m.col = m.col - 1
    if not canUse(m.row, m.col) then m.col = 0
  else if key = "right" then
    if m.row = last or m.col = 2 then return false
    if canUse(m.row, m.col + 1) then
      m.col = m.col + 1
    else if m.col = 0 then
      m.col = 2
    else
      return false
    end if
  else if key = "OK" then
    press_()
  else
    return false
  end if
  paint()
  return true
end function

sub press_()
  if m.row = m.rows.Count() then
    save({ reset: true })
    return
  end if
  x = m.rows[m.row]
  if m.col = 0 then
    if x.on and shownCount() = 1 then
      showToast("Keep at least one row", "Home would be empty without it.", "warn")
      return
    end if
    x.on = not x.on
  else
    ' The focus goes along with the row; at the top or bottom, the other button takes over
    to_ = m.row - 1
    if m.col = 2 then to_ = m.row + 1
    m.rows[m.row] = m.rows[to_]
    m.rows[to_] = x
    m.row = to_
    if not canUse(m.row, m.col) then m.col = 3 - m.col
  end if
  saveRows()
end sub

function shownCount() as integer
  n = 0
  for each x in m.rows
    if x.on then n = n + 1
  end for
  return n
end function
