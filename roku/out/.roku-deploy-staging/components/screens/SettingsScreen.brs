sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("info").font = fnt("regular", 32)
  m.buttons = m.top.FindNode("buttons")
  m.buttons.textFont = fnt("mono", 26)
  m.buttons.focusedTextFont = fnt("mono", 26)
  m.choices = []
  labels = []
  if m.global.shared then
    labels.Push("SWITCH PROFILE")
    m.choices.Push("profiles")
  end if
  labels.Push("UNLINK THIS TV")
  m.choices.Push("unlink")
  labels.Push("CHANGE SERVER")
  m.choices.Push("changeServer")
  m.buttons.buttons = labels
  m.buttons.ObserveField("buttonSelected", "onButton")
  kind = "Personal (" + orEmpty(m.global.profileName) + ")"
  if m.global.shared then kind = "Shared (watching as " + orEmpty(m.global.profileName) + ")"
  ai = CreateObject("roAppInfo")
  m.top.FindNode("info").text = "Server:  " + m.global.server + Chr(10) + "This TV:  " + m.global.deviceName + Chr(10) + "Linked as:  " + kind + Chr(10) + "App version:  " + ai.GetVersion() + Chr(10) + Chr(10) + "To remove this TV from SignalBox, use Settings → TVs on the web, or Unlink here." + Chr(10) + "Privacy policy and terms: signalbox.site"
end sub

sub onTakeFocus()
  m.buttons.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub onButton()
  choice = m.choices[m.buttons.buttonSelected]
  if choice = "unlink" then
    ' Tell SignalBox first, so this TV's keys stop working there too
    apiCall("unlink", "POST", "/api/tv/unlink")
  else
    go(choice)
  end if
end sub

sub handleApi(id as string, r as object)
  if id = "unlink" then go("unlink")
end sub
