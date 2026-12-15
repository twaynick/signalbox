' The app's root: decides the first screen, moves between screens, and shows pop-up notes.

sub init()
  m.global.AddFields({ server: "", token: "", mediaKey: "", profileId: "", profileName: "", shared: false, caps: "", deviceName: "", toast: {} })
  m.reg = CreateObject("roRegistrySection", "signalbox")
  m.global.server = readReg("server")
  m.global.token = readReg("token")
  m.global.mediaKey = readReg("mediaKey")
  m.global.shared = readReg("shared") = "1"
  di = CreateObject("roDeviceInfo")
  m.global.deviceName = di.GetFriendlyName()
  m.global.caps = deviceCaps(di)
  m.stack = []
  m.screens = m.top.FindNode("screens")
  m.toast = m.top.FindNode("toast")
  m.top.FindNode("toastText").font = fnt("semibold", 30)
  m.top.FindNode("toastSub").font = fnt("regular", 24)
  m.toastTimer = m.top.FindNode("toastTimer")
  m.toastTimer.ObserveField("fire", "hideToast")
  m.global.ObserveField("toast", "onToast")
  start()
end sub

' What this TV can play as it is; SignalBox converts the rest
function deviceCaps(di as object) as string
  mode = di.GetVideoMode()
  maxH = "1080"
  if Instr(1, mode, "2160") > 0 then maxH = "2160"
  if Instr(1, mode, "720") > 0 then maxH = "720"
  c = "hevc=" + yesNo(di.CanDecodeVideo({ Codec: "hevc" }))
  c = c + "&hevc10=" + yesNo(di.CanDecodeVideo({ Codec: "hevc", Profile: "main 10" }))
  c = c + "&vp9=" + yesNo(di.CanDecodeVideo({ Codec: "vp9" }))
  c = c + "&av1=" + yesNo(di.CanDecodeVideo({ Codec: "av1" }))
  c = c + "&ac3=" + yesNo(di.CanDecodeAudio({ Codec: "ac3" }))
  c = c + "&eac3=" + yesNo(di.CanDecodeAudio({ Codec: "eac3" }))
  c = c + "&dts=" + yesNo(di.CanDecodeAudio({ Codec: "dts" }))
  return c + "&maxHeight=" + maxH
end function

function yesNo(r as dynamic) as string
  if r <> invalid and r.result = true then return "1"
  return "0"
end function

function flag(b as boolean) as string
  if b then return "1"
  return "0"
end function

function readReg(key as string) as string
  if m.reg.Exists(key) then return m.reg.Read(key)
  return ""
end function

sub writeReg(key as string, value as string)
  m.reg.Write(key, value)
  m.reg.Flush()
end sub

' Where to begin: the address first, then linking, then (on a shared TV) who's watching
sub start()
  clearStack()
  if m.global.server = "" then
    push("SetupScreen", {})
  else if m.global.token = "" then
    push("PairScreen", {})
  else
    apiCall("me", "GET", "/api/tv/me")
  end if
end sub

sub handleApi(id as string, r as object)
  if id <> "me" then return
  if r.status = 401 then
    ' The TV was removed in SignalBox: link it again
    m.global.token = ""
    writeReg("token", "")
    push("PairScreen", {})
  else if not r.ok then
    push("ErrorScreen", { message: errorText(r), retry: true })
  else
    m.global.shared = r.data.tv.shared
    writeReg("shared", flag(m.global.shared))
    if m.global.shared then
      m.global.profileId = ""
      push("ProfileScreen", { profiles: r.data.profiles })
    else
      m.global.profileId = ""
      m.global.profileName = r.data.user.name
      push("HomeScreen", {})
    end if
  end if
end sub

sub push(name as string, args as object)
  node = CreateObject("roSGNode", name)
  if node = invalid then return
  node.args = args
  node.ObserveField("nav", "onNav")
  if m.stack.Count() > 0 then m.stack.Peek().visible = false
  m.screens.AppendChild(node)
  m.stack.Push(node)
  node.takeFocus = true
end sub

sub pop()
  if m.stack.Count() <= 1 then return
  node = m.stack.Pop()
  node.leaving = true
  m.screens.RemoveChild(node)
  top = m.stack.Peek()
  top.visible = true
  top.resumed = true
  top.takeFocus = true
end sub

sub clearStack()
  while m.stack.Count() > 0
    n = m.stack.Pop()
    n.leaving = true
    m.screens.RemoveChild(n)
  end while
end sub

' Screens ask to move with their "nav" field: { dest, args, replace }
sub onNav(event as object)
  n = event.GetData()
  if n = invalid or n.dest = invalid then return
  args = n.args
  if args = invalid then args = {}
  if n.dest = "back" then
    pop()
  else if n.dest = "start" then
    start()
  else if n.dest = "linked" then
    writeReg("server", m.global.server)
    writeReg("token", m.global.token)
    writeReg("mediaKey", m.global.mediaKey)
    writeReg("shared", flag(m.global.shared))
    start()
  else if n.dest = "unlink" then
    m.global.token = ""
    m.global.mediaKey = ""
    writeReg("token", "")
    writeReg("mediaKey", "")
    start()
  else if n.dest = "changeServer" then
    m.global.server = ""
    m.global.token = ""
    writeReg("server", "")
    writeReg("token", "")
    start()
  else if n.dest = "profiles" then
    m.global.profileId = ""
    start()
  else if n.dest = "home" then
    clearStack()
    push("HomeScreen", {})
  else
    if n.replace = true and m.stack.Count() > 1 then
      old = m.stack.Pop()
      old.leaving = true
      m.screens.RemoveChild(old)
    end if
    push(n.dest, args)
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "back" and m.stack.Count() > 1 then
    pop()
    return true
  end if
  return false
end function

sub onToast()
  t = m.global.toast
  if t = invalid or t.text = invalid then return
  m.top.FindNode("toastText").text = t.text
  m.top.FindNode("toastSub").text = t.sub
  m.toast.visible = true
  m.toastTimer.control = "stop"
  m.toastTimer.control = "start"
end sub

sub hideToast()
  m.toast.visible = false
end sub
