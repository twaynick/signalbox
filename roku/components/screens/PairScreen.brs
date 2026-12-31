sub init()
  m.top.FindNode("title").font = fnt("bold", 72)
  m.top.FindNode("steps").font = fnt("regular", 34)
  m.top.FindNode("codeLbl").font = fnt("mono", 28)
  m.top.FindNode("code").font = fnt("mono", 120)
  m.top.FindNode("expires").font = fnt("regular", 28)
  m.top.FindNode("status").font = fnt("regular", 28)
  m.buttons = m.top.FindNode("buttons")
  m.buttons.textFont = fnt("mono", 28)
  m.buttons.focusedTextFont = fnt("mono", 28)
  m.buttons.ObserveField("buttonSelected", "onButton")
  m.poll = m.top.FindNode("poll")
  m.poll.ObserveField("fire", "doPoll")
  m.tick = m.top.FindNode("tick")
  m.tick.ObserveField("fire", "onTick")
  m.top.FindNode("scanLbl").font = fnt("mono", 24)
  m.qr = m.top.FindNode("qr")
  m.qr.ObserveField("loadStatus", "onQr")
  m.mode = "signin"
  m.demo = false
  paint()
end sub

' First it asks how to sign in, like a streaming app: on this TV with username and password (first),
' or with your phone (the code and QR). Back from the phone screen comes back to that question.
' A public demo server (SB_DEMO_USER) also offers its demo account as the first button, ready to press.
sub paint()
  if m.mode = "code" then
    m.top.FindNode("title").text = "Link this TV"
    m.top.FindNode("steps").text = "1.  On your phone or computer, open SignalBox:" + Chr(10) + "     " + m.global.server + "/link" + Chr(10) + Chr(10) + "2.  Type the code shown here, or scan the QR code with your phone's camera." + Chr(10) + Chr(10) + "3.  This TV links by itself a few seconds later."
    m.actions = ["code", "signin", "server"]
    labels = ["NEW CODE", "SIGN IN ON THIS TV", "CHANGE SERVER"]
  else
    m.top.FindNode("title").text = "Sign in"
    m.top.FindNode("steps").text = "How do you want to sign in?" + Chr(10) + Chr(10) + "On this TV, type the username and password you use for SignalBox. With your phone, scan a QR code or type a short code instead." + Chr(10) + Chr(10) + "Server:  " + m.global.server
    m.actions = ["signin", "phone", "server"]
    labels = ["SIGN IN ON THIS TV", "USE MY PHONE", "CHANGE SERVER"]
  end if
  if m.demo then
    m.actions.Unshift("demo")
    labels.Unshift("TRY THE DEMO")
  end if
  m.top.FindNode("codePanel").visible = (m.mode = "code")
  m.buttons.buttons = labels
  m.buttons.focusButton = 0
end sub

sub onTakeFocus()
  m.buttons.SetFocus(true)
  if m.pairId = invalid then startPair()
end sub
sub onResumed()
end sub
sub onLeaving()
  m.poll.control = "stop"
  m.tick.control = "stop"
end sub

sub startPair()
  m.top.FindNode("code").text = "······"
  m.top.FindNode("status").text = ""
  m.qr.opacity = 0
  di = CreateObject("roDeviceInfo")
  apiCall("start", "POST", "/api/tv/pair/start", keepCase(["deviceName", m.global.deviceName, "model", di.GetModelDisplayName(), "pairId", orEmpty(m.pairId), "poll", orEmpty(m.pollSecret)]))
end sub

' Center the code at its real size (296 or 328 pixels, depending on how long the address is)
sub onQr()
  if m.qr.loadStatus <> "ready" then
    if m.qr.loadStatus = "failed" then m.qr.opacity = 0
    return
  end if
  w = m.qr.bitmapWidth
  m.qr.width = w
  m.qr.height = m.qr.bitmapHeight
  m.qr.translation = [Int((680 - w) / 2), 404]
  m.qr.opacity = 1
end sub

sub doPoll()
  if m.pairId = invalid then return
  apiCall("poll", "POST", "/api/tv/pair/poll", keepCase(["pairId", m.pairId, "poll", m.pollSecret]))
end sub

sub onTick()
  m.left = m.left - 1
  if m.left <= 0 then
    startPair()
    return
  end if
  m.top.FindNode("expires").text = "Expires in " + clockText(m.left)
end sub

sub handleApi(id as string, r as object)
  if id = "start" then
    if not r.ok then
      m.top.FindNode("status").text = errorText(r)
      return
    end if
    m.pairId = r.data.pairId
    m.pollSecret = r.data.poll
    m.top.FindNode("code").text = r.data.code
    ' The QR opens /link?code=… on their phone. Only this TV can fetch it (pairId + poll secret).
    m.qr.uri = m.global.server + "/api/tv/pair/qr.png?scale=8&pairId=" + r.data.pairId.EncodeUriComponent() + "&poll=" + r.data.poll.EncodeUriComponent()
    m.left = r.data.expiresIn
    m.poll.control = "start"
    m.tick.control = "start"
    if r.data.demo = true and not m.demo then
      m.demo = true
      paint()
      if m.top.GetScene().dialog = invalid then m.buttons.SetFocus(true)
    end if
  else if id = "poll" then
    if not r.ok or r.data = invalid then return
    if r.data.status = "linked" then
      finishLink(r.data)
    else if r.data.status = "expired" then
      startPair()
    end if
  else if id = "demo" then
    if r.ok and r.data <> invalid and r.data.status = "linked" then
      finishLink(r.data)
    else
      m.top.FindNode("status").text = errorText(r)
      if r.status = 410 then startPair()
    end if
  else if id = "password" then
    if r.ok and r.data <> invalid and r.data.status = "linked" then
      finishLink(r.data)
    else if r.status <> 429 and r.data <> invalid and r.data.needTfa = true then
      ' Two-factor sign-in: ask for the code, and again if it was wrong
      m.top.FindNode("status").text = ""
      problem = ""
      if r.status = 401 then problem = errorText(r)
      askCode(problem)
    else
      m.password = invalid
      st = m.top.FindNode("status")
      st.text = errorText(r)
      ' A server from before 0.31 doesn't know this sign-in and answers as if you weren't signed in
      if r.status = 401 and r.data <> invalid and r.data.error = "Please sign in" then st.text = "Your SignalBox server is older than this app and can't do this yet. Update SignalBox on the server, or choose Use my phone."
      if r.status = 410 then startPair()
    end if
  end if
end sub

sub finishLink(data as object)
  m.password = invalid
  m.poll.control = "stop"
  m.tick.control = "stop"
  m.global.token = data.token
  m.global.mediaKey = data.mediaKey
  m.global.shared = data.shared
  showToast("Linked as " + data.name, "Welcome to SignalBox")
  go("linked")
end sub

' Signing in right here with the remote: username, then password (the password keyboard hides what's typed)
sub askUsername()
  d = CreateObject("roSGNode", "StandardKeyboardDialog")
  d.title = "Your SignalBox username"
  d.message = ["The one you use to sign in on a phone or computer"]
  d.keyboardDomain = "generic"
  d.text = orEmpty(m.username)
  ' One button only (Back cancels), so pressing Down any number of times from the keyboard lands on it.
  ' Roku's sign-in scripts rely on that, whatever the keyboard's layout on a given TV.
  d.buttons = ["Next"]
  d.ObserveField("buttonSelected", "onUsername")
  d.ObserveField("wasClosed", "onDialogClosed")
  m.dialog = d
  m.top.GetScene().dialog = d
end sub

sub onUsername()
  d = m.dialog
  choice = d.buttonSelected
  name = d.text.Trim()
  d.close = true
  m.buttons.SetFocus(true)
  if choice <> 0 or name = "" then return
  m.username = name
  p = CreateObject("roSGNode", "StandardKeyboardDialog")
  p.title = "Password for " + name
  p.keyboardDomain = "password"
  p.textEditBox.secureMode = true
  p.buttons = ["Sign in"]
  p.ObserveField("buttonSelected", "onPassword")
  p.ObserveField("wasClosed", "onDialogClosed")
  m.dialog = p
  m.top.GetScene().dialog = p
end sub

sub onPassword()
  d = m.dialog
  choice = d.buttonSelected
  pw = d.text
  d.close = true
  m.buttons.SetFocus(true)
  if choice <> 0 or pw = "" or m.pairId = invalid then return
  m.password = pw
  signIn("")
end sub

sub signIn(code as string)
  m.top.FindNode("status").text = "Signing in…"
  apiCall("password", "POST", "/api/tv/pair/password", keepCase(["pairId", m.pairId, "poll", m.pollSecret, "username", m.username, "password", m.password, "code", code]))
end sub

' For people with two-factor sign-in on: the 6 digits from the authenticator app on their phone
sub askCode(problem as string)
  d = CreateObject("roSGNode", "StandardKeyboardDialog")
  d.title = "Two-factor code"
  msg = "Type the 6-digit code from your authenticator app."
  if problem <> "" then msg = problem
  d.message = [msg]
  d.keyboardDomain = "numeric"
  d.buttons = ["Sign in"]
  d.ObserveField("buttonSelected", "onCode")
  d.ObserveField("wasClosed", "onDialogClosed")
  m.dialog = d
  m.top.GetScene().dialog = d
end sub

sub onCode()
  d = m.dialog
  choice = d.buttonSelected
  code = d.text.Trim()
  d.close = true
  m.buttons.SetFocus(true)
  if choice <> 0 or code = "" or m.pairId = invalid or m.password = invalid then
    m.password = invalid
    return
  end if
  signIn(code)
end sub

' Back on a keyboard closes it without a button: the buttons get the focus again
sub onDialogClosed()
  if m.top.GetScene().dialog = invalid then m.buttons.SetFocus(true)
end sub

sub onButton()
  a = m.actions[m.buttons.buttonSelected]
  if a = "demo" then
    if m.pairId = invalid then return
    m.top.FindNode("status").text = "Signing in to the demo…"
    apiCall("demo", "POST", "/api/tv/pair/demo", keepCase(["pairId", m.pairId, "poll", m.pollSecret]))
  else if a = "code" then
    startPair()
  else if a = "phone" then
    m.mode = "code"
    paint()
    m.buttons.SetFocus(true) ' new buttons: make sure Back reaches this screen
  else if a = "signin" then
    askRoku()
  else
    go("changeServer")
  end if
end sub

' Roku asks every app with sign-in to show its own "share your info" screen first (certification RP 2.1).
' SignalBox accounts use a username, so the answer isn't used: Share or Cancel, the email is
' never saved or sent anywhere, and the username keyboard comes next either way.
sub askRoku()
  if m.store = invalid then
    m.store = CreateObject("roSGNode", "ChannelStore")
    if m.store = invalid then
      askUsername()
      return
    end if
    m.store.ObserveField("userData", "onRokuAnswer")
    m.top.AppendChild(m.store)
  end if
  info = CreateObject("roSGNode", "ContentNode")
  info.AddFields({ context: "signin" })
  m.store.requestedUserDataInfo = info
  m.store.requestedUserData = "email"
  m.store.command = "getUserData"
end sub

sub onRokuAnswer()
  if m.top.GetScene().dialog <> invalid then return ' the username keyboard is already up
  m.buttons.SetFocus(true)
  askUsername()
end sub

' Back on the phone screen returns to "How do you want to sign in?"
function onKeyEvent(key as string, press as boolean) as boolean
  if press and key = "back" and m.mode = "code" then
    m.mode = "signin"
    paint()
    m.buttons.SetFocus(true)
    return true
  end if
  return false
end function
