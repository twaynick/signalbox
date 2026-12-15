sub init()
  t = theme()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("body").font = fnt("regular", 32)
  m.status = m.top.FindNode("status")
  m.status.font = fnt("regular", 30)
  m.buttons = m.top.FindNode("buttons")
  m.buttons.textFont = fnt("mono", 30)
  m.buttons.focusedTextFont = fnt("mono", 30)
  m.buttons.buttons = ["ENTER THE ADDRESS"]
  m.buttons.ObserveField("buttonSelected", "openKeyboard")
  word = m.top.FindNode("word")
  a = lbl(word, "SIGNAL", "mono", 54, t.muted, 0, 0)
  b = lbl(word, "BOX", "mono", 54, t.cyan, 0, 0)
  a.width = 960
  a.horizAlign = "right"
  b.translation = [962, 0]
  m.address = m.global.server
  if m.address = "" then m.address = "http://192.168.1."
end sub

sub onTakeFocus()
  m.buttons.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub openKeyboard()
  d = CreateObject("roSGNode", "StandardKeyboardDialog")
  d.title = "SignalBox address"
  d.message = ["Like 192.168.1.130:1111 (the same one you use in a browser)"]
  d.text = m.address
  d.buttons = ["Connect", "Cancel"]
  d.ObserveField("buttonSelected", "onKeyboardButton")
  m.dialog = d
  m.top.GetScene().dialog = d
end sub

sub onKeyboardButton()
  d = m.dialog
  choice = d.buttonSelected
  text = d.text
  d.close = true
  m.buttons.SetFocus(true)
  if choice <> 0 then return
  addr = text.Trim()
  if addr = "" then return
  if Left(LCase(addr), 4) <> "http" then addr = "http://" + addr
  while Right(addr, 1) = "/"
    addr = Left(addr, Len(addr) - 1)
  end while
  ' No port given: SignalBox's usual one
  rest = Mid(addr, Instr(1, addr, "//") + 2)
  if Instr(1, rest, ":") = 0 and Instr(1, rest, "/") = 0 and Left(LCase(addr), 5) = "http:" then addr = addr + ":1111"
  m.address = addr
  m.status.color = theme().muted
  m.status.text = "Checking " + addr + "…"
  task = CreateObject("roSGNode", "ApiTask")
  task.request = { id: "health", method: "GET", path: "/healthz", server: addr }
  task.ObserveField("response", "onApiResponse")
  if m.tasks = invalid then m.tasks = {}
  m.tasks["health"] = task
  task.control = "RUN"
end sub

sub handleApi(id as string, r as object)
  if id <> "health" then return
  if r.ok and r.data <> invalid and r.data.ok = true then
    m.global.server = m.address
    m.status.color = theme().green
    m.status.text = "Found SignalBox " + r.data.version
    go("linked")
  else
    m.status.color = theme().red
    if r.error <> "" then
      m.status.text = "Couldn't reach " + m.address + ". Check the address, and that this TV is on the same network."
    else
      m.status.text = "That address answered, but it isn't SignalBox."
    end if
  end if
end sub
