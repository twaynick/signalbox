' SignalBox for Roku: starts the app and keeps it running until it's closed.
sub Main(args as dynamic)
  screen = CreateObject("roSGScreen")
  port = CreateObject("roMessagePort")
  screen.SetMessagePort(port)
  ' Deep links that arrive while the app is already open (set up before the screen shows)
  input = CreateObject("roInput")
  input.SetMessagePort(port)
  m.global = screen.GetGlobalNode()
  m.global.AddFields({ launchArgs: args })
  scene = screen.CreateScene("MainScene")
  screen.Show()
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
