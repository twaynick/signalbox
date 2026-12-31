sub init()
  m.top.FindNode("title").font = fnt("bold", 72)
  m.top.FindNode("hint").font = fnt("regular", 28)
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("itemSelected", "onPick")
end sub

sub onTakeFocus()
  if m.grid.content = invalid then build(m.top.args.profiles)
  m.grid.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub build(profiles as dynamic)
  root = CreateObject("roSGNode", "ContentNode")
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
    item(root, { title: shown, pid: p.id.ToStr(), color: hexColor(p.color), pname: p.name, pin: p.pin = true, pic: av, bg: bgc, avatarId: orEmpty(p.avatar) })
  end for
  n = profiles.Count()
  if n > 6 then n = 6
  if n < 1 then n = 1
  ' Center the row
  m.grid.numColumns = n
  m.grid.translation = [(1920 - (n * 244 + (n - 1) * 36)) / 2, 428]
  m.grid.content = root
end sub

sub onPick()
  p = m.grid.content.GetChild(m.grid.itemSelected)
  m.picked = p
  if p.pin = true then
    askPin("")
    return
  end if
  use(p.pid)
end sub

sub use(profile as string)
  m.global.profileId = profile
  m.global.profileName = m.picked.pname
  ' MainScene asks SignalBox about this person (their colour, first-run questions) before Home
  go("picked")
end sub

' A profile with a PIN: Roku's own number pad (a numbers-only keyboard on older Rokus)
sub askPin(problem as string)
  msg = "Enter the 4-number PIN for " + m.picked.pname + "."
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
  d.title = "PIN"
  d.message = [msg]
  d.buttons = ["OK", "Cancel"]
  d.ObserveField("buttonSelected", "onPinButton")
  d.ObserveField("wasClosed", "onPinClosed")
  m.dialog = d
  m.top.GetScene().dialog = d
end sub

sub onPinButton()
  d = m.dialog
  if d = invalid then return
  choice = d.buttonSelected
  if m.pinKind = "pad" then pin = d.pin else pin = d.text
  d.close = true
  m.dialog = invalid
  m.grid.SetFocus(true)
  if choice <> 0 then return
  apiCall("pin", "POST", "/api/tv/profile", { id: m.picked.pid, pin: pin })
end sub

sub onPinClosed()
  m.dialog = invalid
  m.grid.SetFocus(true)
end sub

sub handleApi(id as string, r as object)
  if id = "pin" then
    if r.ok then
      use(r.data.profile)
    else
      askPin(errorText(r))
    end if
  end if
end sub
