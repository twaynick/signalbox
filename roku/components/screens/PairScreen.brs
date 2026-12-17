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
  m.buttons.buttons = ["NEW CODE", "CHANGE SERVER"]
  m.buttons.ObserveField("buttonSelected", "onButton")
  m.poll = m.top.FindNode("poll")
  m.poll.ObserveField("fire", "doPoll")
  m.tick = m.top.FindNode("tick")
  m.tick.ObserveField("fire", "onTick")
  m.top.FindNode("scanLbl").font = fnt("mono", 24)
  m.qr = m.top.FindNode("qr")
  m.qr.ObserveField("loadStatus", "onQr")
  host = m.global.server
  m.top.FindNode("steps").text = "1.  On your phone or computer, open SignalBox:" + Chr(10) + "     " + host + "/link" + Chr(10) + Chr(10) + "2.  Type the code shown here, or scan the QR code with your phone's camera." + Chr(10) + Chr(10) + "3.  This TV links by itself a few seconds later."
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
  else if id = "poll" then
    if not r.ok or r.data = invalid then return
    if r.data.status = "linked" then
      m.poll.control = "stop"
      m.tick.control = "stop"
      m.global.token = r.data.token
      m.global.mediaKey = r.data.mediaKey
      m.global.shared = r.data.shared
      showToast("Linked as " + r.data.name, "Welcome to SignalBox")
      go("linked")
    else if r.data.status = "expired" then
      startPair()
    end if
  end if
end sub

sub onButton()
  if m.buttons.buttonSelected = 0 then
    startPair()
  else
    go("changeServer")
  end if
end sub
