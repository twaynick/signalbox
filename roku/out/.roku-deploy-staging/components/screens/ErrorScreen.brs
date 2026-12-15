sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("text").font = fnt("regular", 32)
  m.buttons = m.top.FindNode("buttons")
  m.buttons.textFont = fnt("mono", 26)
  m.buttons.focusedTextFont = fnt("mono", 26)
  m.buttons.buttons = ["TRY AGAIN", "CHANGE SERVER"]
  m.buttons.ObserveField("buttonSelected", "onButton")
end sub

sub onTakeFocus()
  m.top.FindNode("text").text = m.top.args.message + Chr(10) + Chr(10) + "Server: " + m.global.server
  m.buttons.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub onButton()
  if m.buttons.buttonSelected = 0 then
    go("start")
  else
    go("changeServer")
  end if
end sub

sub handleApi(id as string, r as object)
end sub
