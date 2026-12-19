' Two quick questions the first time someone uses the TV app:
' 1. their colour (saved on SignalBox, so the web app and their other TVs follow it)
' 2. how subtitles should work on this TV (kept on the TV, like the per-movie choice)
' Back on the first question skips both. Either way they aren't asked again.

sub init()
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("text").font = fnt("regular", 32)
  m.top.FindNode("hint").font = fnt("regular", 26)
  m.box = m.top.FindNode("choices")
  m.step = 1
  m.busy = false
  m.subs = [
    { id: "", name: "Follow the TV's caption setting", sub: "On when captions are on in the Roku's own settings" },
    { id: "eng", name: "Always on, in English", sub: "When a movie or episode has English subtitles" },
    { id: "off", name: "Off", sub: "Turn them on for one movie from its page when you want them" }
  ]
end sub

sub onTakeFocus()
  if m.items = invalid then showStep(1)
  m.top.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub showStep(n as integer)
  m.step = n
  m.box.RemoveChildrenIndex(m.box.GetChildCount(), 0)
  m.items = []
  name = orEmpty(m.global.profileName)
  if n = 1 then
    m.top.FindNode("kicker").text = "WELCOME  ·  1 OF 2"
    if name <> "" then m.top.FindNode("title").text = "Hi " + name + ", pick your colour" else m.top.FindNode("title").text = "Pick your colour"
    m.top.FindNode("text").text = "It's the highlight colour on this TV, your other TVs and the SignalBox web app. You can change it any time in Settings."
    m.top.FindNode("hint").text = "OK to choose  ·  Back to skip these questions"
    m.list = themes()
    m.index = 0
    for i = 0 to m.list.Count() - 1
      if m.list[i].id = accent().id then m.index = i
      x = m.list[i]
      g = m.box.CreateChild("Group")
      g.translation = [i * 284, 0]
      ' The focused one gets a ring in its own colour, right on the edge
      ring = g.CreateChild("Poster")
      ring.uri = "pkg:/images/tile_ring.9.png"
      ring.width = 268
      ring.height = 248
      ring.translation = [-4, -4]
      ring.blendColor = x.hex + "FF"
      bg = g.CreateChild("Poster")
      bg.uri = "pkg:/images/btn.9.png"
      bg.width = 260
      bg.height = 240
      dot = g.CreateChild("Poster")
      dot.uri = "pkg:/images/pill.9.png"
      dot.width = 96
      dot.height = 96
      dot.translation = [82, 40]
      dot.blendColor = x.hex + "FF"
      nm = lbl(g, x.name, "semibold", 32, "0xC8D6E5FF", 0, 164, 260)
      nm.horizAlign = "center"
      m.items.Push({ bg: bg, ring: ring, name: nm, hex: x.hex })
    end for
  else
    m.top.FindNode("kicker").text = "WELCOME  ·  2 OF 2"
    m.top.FindNode("title").text = "Subtitles on this TV"
    m.top.FindNode("text").text = "What should happen when a movie or episode has subtitles? You can still pick other ones from any movie's page."
    m.top.FindNode("hint").text = "OK to choose  ·  Back to change your colour"
    m.list = m.subs
    m.index = 0
    for i = 0 to m.list.Count() - 1
      if m.list[i].id = subsPref() then m.index = i
      g = m.box.CreateChild("Group")
      g.translation = [0, i * 124]
      bg = g.CreateChild("Poster")
      bg.width = 1100
      bg.height = 108
      nm = lbl(g, m.list[i].name, "semibold", 34, "0xE6EDF5FF", 40, 14, 1020)
      sb = lbl(g, m.list[i].sub, "regular", 26, "0x8798ADFF", 40, 60, 1020)
      m.items.Push({ bg: bg, name: nm, sub: sb, hex: pickedHex() })
    end for
  end if
  paint()
end sub

' The focused choice is filled; on the colour step the words on top follow the colour you're on, as a preview
sub paint()
  for i = 0 to m.items.Count() - 1
    it = m.items[i]
    if it.ring <> invalid then
      it.ring.visible = (i = m.index)
      if i = m.index then it.name.color = it.hex + "FF" else it.name.color = "0xC8D6E5FF"
    else if i = m.index then
      it.bg.uri = "pkg:/images/btn_white.9.png"
      it.bg.blendColor = it.hex + "FF"
      it.name.color = "0x0A0C10FF"
      if it.sub <> invalid then it.sub.color = "0x0A0C10CC"
    else
      it.bg.uri = "pkg:/images/btn.9.png"
      it.bg.blendColor = "0xFFFFFFFF"
      it.name.color = "0xE6EDF5FF"
      if it.sub <> invalid then it.sub.color = "0x8798ADFF"
    end if
  end for
  m.top.FindNode("kicker").color = m.items[m.index].hex + "FF"
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.busy then return true
  across = (m.step = 1)
  if (across and key = "left") or (not across and key = "up") then
    if m.index > 0 then m.index = m.index - 1
  else if (across and key = "right") or (not across and key = "down") then
    if m.index < m.items.Count() - 1 then m.index = m.index + 1
  else if key = "OK" then
    choose()
  else if key = "back" then
    if m.step = 2 then
      showStep(1)
    else
      finish(false)
    end if
  else
    return true
  end if
  paint()
  return true
end function

sub choose()
  if m.step = 1 then
    pick = m.list[m.index].id
    if pick = accent().id then
      showStep(2)
    else
      m.busy = true
      apiCall("theme", "POST", "/api/tv/theme", { theme: pick })
    end if
  else
    regSet("subs", m.list[m.index].id)
    finish(true)
  end if
end sub

sub finish(answered as boolean)
  m.busy = true
  m.answered = answered
  apiCall("welcome", "POST", "/api/tv/welcome", {})
end sub

sub handleApi(id as string, r as object)
  m.busy = false
  if id = "theme" then
    if r.ok then
      ' Repaints the app in the new colour; this screen draws the next question in it
      m.picked = r.data.theme
      go("useTheme", { theme: r.data.theme })
      showStep(2)
    else
      showToast("Couldn't save your colour", errorText(r))
    end if
  else if id = "welcome" then
    ' Even if saving that failed, carry on to Home: at worst they're asked once more next time
    if m.answered = true then showToast("You're all set", "Change your colour any time in Settings")
    go("home")
  end if
end sub

' The colour just picked (the app's own may not have caught up yet)
function pickedHex() as string
  for each x in themes()
    if m.picked <> invalid and x.id = m.picked then return x.hex
  end for
  return accent().hex
end function
