' SignalBox for Roku: starts the app and keeps it running until it's closed.
sub Main(args as dynamic)
  screen = CreateObject("roSGScreen")
  port = CreateObject("roMessagePort")
  screen.SetMessagePort(port)
  m.global = screen.GetGlobalNode()
  m.global.AddFields({ launchArgs: args })
  scene = screen.CreateScene("MainScene")
  screen.Show()
  input = CreateObject("roInput")
  input.SetMessagePort(port)
  while true
    msg = Wait(0, port)
    if type(msg) = "roSGScreenEvent" and msg.IsScreenClosed() then return
    if type(msg) = "roInputEvent" and msg.IsInput() then scene.deepLink = msg.GetInfo()
  end while
end sub
