' Who's watching on a shared TV: pick someone, or add someone ("Add profile", the last one).
' The order comes from Settings > People on the web.
' args: { profiles, manage, addPin } from /api/tv/me. manage is false when the server is too old to add anyone.
' The screen draws and moves between the faces itself, 6 a row.

sub init()
  m.top.FindNode("title").font = fnt("bold", 72)
  m.top.FindNode("hint").font = fnt("regular", 28)
  m.faces = m.top.FindNode("faces")
  m.people = invalid ' the content of each face, in the order shown
  m.tiles = []
  m.at = 0
  m.busy = false
  m.perRow = 6
end sub

sub onTakeFocus()
  if m.people = invalid then
    a = m.top.args
    m.manage = a.manage = true
    m.addPin = a.addPin = true
    setPeople(a.profiles)
    build()
  end if
  refocus()
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

' The question on top, if there is one, or the screen
sub refocus()
  if m.box <> invalid then m.box.SetFocus(true) else m.top.SetFocus(true)
end sub

sub setPeople(profiles as dynamic)
  m.people = []
  m.root = CreateObject("roSGNode", "ContentNode")
  if profiles = invalid then profiles = []
  for each p in profiles
    shown = p.name
    if p.pin = true then shown = p.name + " · PIN"
    ' Their picture (just the drawing when they picked a background colour), and that colour
    bgc = avatarBgColor(p.avatarBg)
    av = ""
    if p.avatar <> invalid and bgc <> "" then
      av = avatarLineUrl(p.avatar)
    else if p.avatar <> invalid then
      av = avatarUrl(p.avatar)
    end if
    m.people.Push(item(m.root, { title: shown, pid: p.id.ToStr(), color: hexColor(p.color), pname: p.name, pin: p.pin = true, pic: av, bg: bgc, avatarId: orEmpty(p.avatar) }))
  end for
end sub

' ---------- Drawing ----------

sub build()
  m.faces.RemoveChildrenIndex(m.faces.GetChildCount(), 0)
  m.tiles = []
  for i = 0 to m.people.Count() - 1
    t = m.faces.CreateChild("ProfileItem")
    t.itemContent = m.people[i]
    m.tiles.Push(t)
  end for
  if m.manage then
    t = m.faces.CreateChild("ProfileItem")
    t.itemContent = item(m.root, { title: "Add profile", add: true, color: "0x1C2533FF", pid: "" })
    m.tiles.Push(t)
  end if
  if m.at > m.tiles.Count() - 1 then m.at = m.tiles.Count() - 1
  if m.at < 0 then m.at = 0

  title = m.top.FindNode("title")
  hint = m.top.FindNode("hint")
  two = m.tiles.Count() > m.perRow
  m.top.FindNode("mark").visible = not two
  if two then
    title.translation = [0, 100]
    m.faces.translation = [0, 240]
    hint.translation = [0, 940]
  else
    title.translation = [0, 250]
    m.faces.translation = [0, 428]
    hint.translation = [0, 900]
  end if
  place()
  paint()
end sub

' Where the face at i goes: 6 a row, each row in the middle
function spot(i as integer) as object
  row = Int(i / m.perRow)
  n = m.tiles.Count() - row * m.perRow
  if n > m.perRow then n = m.perRow
  x = (1920 - (n * 244 + (n - 1) * 36)) / 2 + (i - row * m.perRow) * 280
  return [Int(x), (row - topRow()) * 322]
end function

' Two rows fit; with more, the one you're on is always one of them
function topRow() as integer
  row = Int(m.at / m.perRow)
  if row < 2 then return 0
  return row - 1
end function

sub place()
  first = topRow()
  for i = 0 to m.tiles.Count() - 1
    m.tiles[i].translation = spot(i)
    row = Int(i / m.perRow)
    m.tiles[i].visible = (row >= first and row < first + 2)
  end for
end sub

sub paint()
  for i = 0 to m.tiles.Count() - 1
    t = m.tiles[i]
    t.gridHasFocus = (i = m.at)
    if i = m.at then t.focusPercent = 1 else t.focusPercent = 0
  end for
end sub

' ---------- The remote ----------

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.busy or m.box <> invalid then return true
  if m.people = invalid or m.tiles.Count() = 0 then return false
  last = m.tiles.Count() - 1
  if key = "OK" then
    if m.at >= m.people.Count() then askName("", "") else onPick()
    return true
  else if key = "left" then
    if m.at > 0 then m.at = m.at - 1
  else if key = "right" then
    if m.at < last then m.at = m.at + 1
  else if key = "up" then
    if m.at >= m.perRow then m.at = m.at - m.perRow
  else if key = "down" then
    if Int(m.at / m.perRow) < Int(last / m.perRow) then m.at = m.at + m.perRow
    if m.at > last then m.at = last
  else
    return false
  end if
  if m.tiles.Count() > 2 * m.perRow then place()
  paint()
  return true
end function

' ---------- Picking someone ----------

sub onPick()
  p = m.people[m.at]
  m.picked = p
  if p.pin = true then
    askPin("profile", "")
    return
  end if
  use(p.pid)
end sub

sub use(profile as string)
  m.busy = true
  m.global.profileId = profile
  m.global.profileName = m.picked.pname
  ' MainScene asks SignalBox about this person (their colour, first-run questions) before Home
  go("picked")
end sub

' ---------- Adding someone: a name, what they can watch, and an admin's PIN when the server wants one ----------

sub askName(text as string, problem as string)
  d = CreateObject("roSGNode", "StandardKeyboardDialog")
  d.title = "Add profile"
  d.message = ["Type their name. They get their own Watchlist and their own place in what they're watching."]
  if problem <> "" then d.message = [problem]
  d.keyboardDomain = "generic"
  d.text = text
  if d.textEditBox <> invalid then
    d.textEditBox.maxTextLength = 40
    d.textEditBox.cursorPosition = Len(text)
  end if
  d.buttons = ["Next", "Cancel"]
  d.ObserveField("buttonSelected", "onNameButton")
  d.ObserveField("wasClosed", "onDialogClosed")
  m.dialog = d
  m.top.GetScene().dialog = d
end sub

sub onNameButton()
  d = m.dialog
  if d = invalid then return
  choice = d.buttonSelected
  m.newName = d.text.Trim()
  m.dialog = invalid
  d.close = true
  m.top.SetFocus(true)
  if choice <> 0 then return
  if m.newName = "" then
    showToast("No name yet", "Type a name to add a profile")
    return
  end if
  askLimit()
end sub

sub askLimit()
  m.limits = ["", "teens", "kids", "little"]
  d = m.top.CreateChild("SbDialog")
  d.markCurrent = false
  d.kicker = "ADD PROFILE"
  d.title = "What can they watch?"
  d.message = "An admin can change this later on the web."
  d.stacked = true
  d.current = 0
  d.buttons = ["Anything", "Teens: up to PG-13 and TV-14", "Kids: up to PG and TV-PG", "Little kids: G, TV-Y7 and TV-G"]
  d.ObserveField("buttonSelected", "onLimit")
  d.ObserveField("closed", "closeBox")
  m.box = d
  d.SetFocus(true)
end sub

sub closeBox()
  if m.box = invalid then return
  m.top.RemoveChild(m.box)
  m.box = invalid
  m.top.SetFocus(true)
end sub

sub onLimit()
  if m.box = invalid then return
  m.newLimit = m.limits[m.box.buttonSelected]
  closeBox()
  if m.addPin then askPin("add", "") else add("")
end sub

sub add(pin as string)
  m.busy = true
  apiCall("add", "POST", "/api/tv/profiles/add", { name: m.newName, limit: m.newLimit, pin: pin })
end sub

' ---------- A PIN: Roku's own number pad (a numbers-only keyboard on older Rokus) ----------

' what: "profile" for the one picked, or "add" for an admin's, to add someone
sub askPin(what as string, problem as string)
  m.pinFor = what
  if what = "add" then msg = "Adding a profile needs an admin's 4-number PIN." else msg = "Enter the 4-number PIN for " + m.picked.pname + "."
  if problem <> "" then msg = problem
  d = CreateObject("roSGNode", "StandardPinPadDialog")
  if d = invalid then
    d = CreateObject("roSGNode", "StandardKeyboardDialog")
    d.keyboardDomain = "numeric"
    if d.textEditBox <> invalid then d.textEditBox.secureMode = true
    m.pinKind = "keyboard"
  else
    if d.pinPad <> invalid then d.pinPad.secureMode = true
    m.pinKind = "pad"
  end if
  if what = "add" then d.title = "Admin PIN" else d.title = "PIN"
  d.message = [msg]
  d.buttons = ["OK", "Cancel"]
  d.ObserveField("buttonSelected", "onPinButton")
  d.ObserveField("wasClosed", "onDialogClosed")
  m.dialog = d
  m.top.GetScene().dialog = d
end sub

sub onPinButton()
  d = m.dialog
  if d = invalid then return
  choice = d.buttonSelected
  if m.pinKind = "pad" then pin = d.pin else pin = d.text
  m.dialog = invalid
  d.close = true
  m.top.SetFocus(true)
  if choice <> 0 then return
  if m.pinFor = "add" then
    add(pin)
  else
    m.busy = true
    apiCall("pin", "POST", "/api/tv/profile", { id: m.picked.pid, pin: pin })
  end if
end sub

' Also comes a moment after a button closed it, when the next question may be up already
sub onDialogClosed(event as object)
  if m.dialog <> invalid then
    if not m.dialog.IsSameNode(event.GetRoSGNode()) then return
    m.dialog = invalid
  end if
  refocus()
end sub

' ---------- Answers ----------

sub handleApi(id as string, r as object)
  if id = "pin" then
    m.busy = false
    if r.ok then
      use(r.data.profile)
    else
      askPin("profile", errorText(r))
    end if
  else if id = "add" then
    m.busy = false
    if r.ok then
      ' Straight in as them: the first-time questions (picture, color) come next
      m.picked = { pname: m.newName }
      use(r.data.id.ToStr())
    else if r.status = 403 or r.status = 429 then
      ' A wrong PIN, or one is wanted since this screen was drawn
      if m.addPin then askPin("add", errorText(r)) else askPin("add", "")
      m.addPin = true
    else if r.status = 400 or r.status = 409 then
      askName(m.newName, errorText(r))
    else
      showToast("Couldn't add the profile", errorText(r), "bad")
    end if
  end if
end sub
