' SignalBox for Roku: starts the app and keeps it running until it's closed.
sub Main(args as dynamic)
  screen = CreateObject("roSGScreen")
  port = CreateObject("roMessagePort")
  screen.SetMessagePort(port)
  ' Deep links that arrive while the app is already open (set up before the screen shows)
  input = CreateObject("roInput")
  input.SetMessagePort(port)
  m.global = screen.GetGlobalNode()
  m.global.AddFields({ launchArgs: args, caps: "", deviceName: "" })
  scene = screen.CreateScene("MainScene")
  ' Asking the TV what it can play takes a moment, so the logo goes first. Opened to play something, the answer goes first.
  opened = args <> invalid and args.contentId <> invalid
  if opened then describeTv()
  screen.Show()
  if not opened then describeTv()
  watchMemory(port)
  while true
    msg = Wait(0, port)
    t = type(msg)
    if t = "roSGScreenEvent" then
      if msg.IsScreenClosed() then return
    else if t = "roInputEvent" then
      if msg.IsInput() then scene.deepLink = msg.GetInfo()
    else if t = "roAppMemoryNotificationEvent" then
      info = msg.GetInfo()
      print "SignalBox: memory at "; info.MemoryUsagePercent; "% of the app limit ("; m.memory.GetChannelAvailableMemory(); " KB free)"
    else if t = "roDeviceInfoEvent" then
      info = msg.GetInfo()
      if info.generalMemoryLevel <> invalid then print "SignalBox: device memory is "; info.generalMemoryLevel
    end if
  end while
end sub

' The TV's name and what it can play, for the screens. Done here, on the app's own thread, so it never holds up the picture.
sub describeTv()
  di = CreateObject("roDeviceInfo")
  m.global.deviceName = di.GetFriendlyName()
  m.global.caps = deviceCaps(di)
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

' Ask Roku OS to warn us when the app gets close to its memory limit.
' Older devices without per-app limits get the device-wide low-memory warning instead.
sub watchMemory(port as object)
  m.memory = CreateObject("roAppMemoryMonitor")
  if m.memory <> invalid then
    m.memory.SetMessagePort(port)
    if m.memory.EnableMemoryWarningEvent(true) then
      limit = m.memory.GetChannelMemoryLimit()
      if limit <> invalid then print "SignalBox: memory limit "; limit.maxForegroundMemory; " KB, using "; m.memory.GetMemoryLimitPercent(); "%"
      return
    end if
  end if
  m.deviceInfo = CreateObject("roDeviceInfo")
  m.deviceInfo.SetMessagePort(port)
  m.deviceInfo.EnableLowGeneralMemoryEvent(true)
end sub
