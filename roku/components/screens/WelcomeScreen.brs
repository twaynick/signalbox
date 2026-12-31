' Up to three quick questions the first time someone uses the TV app:
' 1. their picture (shown on Who's watching; skipped if they already have one)
' 2. their color (saved on SignalBox, so the web app and their other TVs follow it)
' 3. how subtitles should work on this TV (kept on the TV, like the per-movie choice)
' Back on the first question skips the rest. Either way they aren't asked again.
' args: { welcome, pic, avatar } from /api/tv/me; { pic: true, fromSettings: true } from Settings.

sub init()
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("text").font = fnt("regular", 32)
  m.top.FindNode("hint").font = fnt("regular", 26)
  m.box = m.top.FindNode("choices")
  m.busy = false
  m.subs = [
    { id: "", name: "Follow the TV's caption setting", sub: "On when captions are on in the Roku's own settings" },
    { id: "eng", name: "Always on, in English", sub: "When a movie or episode has English subtitles" },
    { id: "off", name: "Off", sub: "Turn them on for one movie from its page when you want them" }
  ]
  m.avatars = avatarIds()
end sub

sub onTakeFocus()
  if m.steps = invalid then
    a = m.top.args
    if a = invalid then a = {}
    m.fromSettings = a.fromSettings = true
    m.welcome = a.welcome = true or (a.welcome = invalid and a.pic <> true)
    m.avatar = orEmpty(a.avatar)
    m.bg = orEmpty(a.avatarBg)
    m.steps = []
    if a.pic = true then m.steps.Push("pic")
    if m.welcome and not m.fromSettings then
      m.steps.Push("color")
      m.steps.Push("subs")
    end if
    if m.steps.Count() = 0 then m.steps.Push("color")
    m.at = 0
    showStep()
  end if
  m.top.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

function kickerText() as string
  if m.fromSettings = true then return "SETTINGS"
  if m.steps.Count() = 1 then return "WELCOME"
  return "WELCOME  ·  " + (m.at + 1).ToStr() + " OF " + m.steps.Count().ToStr()
end function

sub showStep()
  m.step = m.steps[m.at]
  m.box.RemoveChildrenIndex(m.box.GetChildCount(), 0)
  m.items = []
  name = orEmpty(m.global.profileName)
  m.top.FindNode("kicker").text = kickerText()
  m.box.translation = [150, 540]
  if m.step = "pic" then
    if name <> "" and m.fromSettings <> true then m.top.FindNode("title").text = "Hi " + name + ", pick your picture" else m.top.FindNode("title").text = "Pick your picture"
    m.top.FindNode("text").text = "It shows on Who's watching. The first one is just your first letter."
    if m.fromSettings = true then
      m.top.FindNode("hint").text = "OK to choose  ·  Back to keep the one you have"
    else
      m.top.FindNode("hint").text = "OK to choose  ·  Back to skip these questions"
    end if
    m.box.translation = [150, 490]
    ' First: just the first letter of their name (the same as no picture), then the pictures, then a row of background colors
    m.list = [""]
    m.list.Append(m.avatars)
    if m.fromSettings = true then m.index = 0 else m.index = 1
    m.zone = "pics"
    for i = 0 to m.list.Count() - 1
      if m.avatar <> "" and m.list[i] = m.avatar then m.index = i
      g = m.box.CreateChild("Group")
      g.translation = [(i Mod 9) * 176, Int(i / 9) * 172]
      base = g.CreateChild("Poster")
      base.uri = "pkg:/images/face_round.png"
      base.width = 150
      base.height = 150
      shade = g.CreateChild("Poster")
      shade.uri = "pkg:/images/face_shade.png"
      shade.width = 150
      shade.height = 150
      pic = g.CreateChild("Poster")
      pic.width = 150
      pic.height = 150
      pic.loadDisplayMode = "scaleToFit"
      initial = invalid
      if m.list[i] = "" then
        initial = lbl(g, UCase(Left(name, 1)), "bold", 64, "0x0A0C10FF", 0, 0, 150)
        initial.height = 150
        initial.horizAlign = "center"
        initial.vertAlign = "center"
      end if
      ' A round ring right on the edge of the picture
      ring = g.CreateChild("Poster")
      ring.uri = "pkg:/images/ring_round.png"
      ring.width = 158
      ring.height = 158
      ring.translation = [-4, -4]
      m.items.Push({ pic: pic, base: base, shade: shade, ring: ring, hex: accent().hex })
    end for
    ' The picture you're on moves for a moment
    m.mover = m.box.CreateChild("MovingFace")
    m.mover.ObserveField("showing", "onMoving")
    m.movingAt = -1
    ' The background colors: the pictures' own, then SignalBox's list
    hd = lbl(m.box, "BACKGROUND", "mono", 22, "0x8798ADFF", 0, 372, 200)
    m.bgList = [""]
    for each x in avatarBgs()
      m.bgList.Push(x.id)
    end for
    m.bgItems = []
    m.bgIndex = 0
    for i = 0 to m.bgList.Count() - 1
      if m.bgList[i] = m.bg then m.bgIndex = i
      g = m.box.CreateChild("Group")
      g.translation = [210 + i * 86, 352]
      dot = g.CreateChild("Poster")
      dot.width = 64
      dot.height = 64
      if m.bgList[i] = "" then
        dot.uri = "pkg:/images/bg_own.png"
      else
        dot.uri = "pkg:/images/face_round.png"
        dot.blendColor = avatarBgColor(m.bgList[i])
        sh = g.CreateChild("Poster")
        sh.uri = "pkg:/images/face_shade.png"
        sh.width = 64
        sh.height = 64
      end if
      ring = g.CreateChild("Poster")
      ring.uri = "pkg:/images/ring_round.png"
      ring.width = 72
      ring.height = 72
      ring.translation = [-4, -4]
      m.bgItems.Push({ ring: ring })
    end for
    paintPics()
  else if m.step = "color" then
    if name <> "" and m.at = 0 then m.top.FindNode("title").text = "Hi " + name + ", pick your color" else m.top.FindNode("title").text = "Pick your color"
    m.top.FindNode("text").text = "It's the highlight color on this TV, your other TVs and the SignalBox web app. You can change it any time in Settings."
    if m.at = 0 then m.top.FindNode("hint").text = "OK to choose  ·  Back to skip these questions" else m.top.FindNode("hint").text = "OK to choose  ·  Back to go back"
    m.list = themes()
    m.index = 0
    for i = 0 to m.list.Count() - 1
      if m.list[i].id = accent().id then m.index = i
      x = m.list[i]
      g = m.box.CreateChild("Group")
      g.translation = [i * 284, 0]
      ' The focused one gets a ring in its own color, right on the edge
      ring = g.CreateChild("Poster")
      ring.uri = "pkg:/images/btn_ring.9.png"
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
    m.top.FindNode("title").text = "Subtitles on this TV"
    m.top.FindNode("text").text = "What should happen when a movie or episode has subtitles? You can still pick other ones from any movie's page."
    m.top.FindNode("hint").text = "OK to choose  ·  Back to change your color"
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

' The focused choice is filled; on the color step the words on top follow the color you're on, as a preview
sub paint()
  for i = 0 to m.items.Count() - 1
    it = m.items[i]
    if it.btn <> invalid then
      it.btn.focused = (i = m.index)
    else if it.pic <> invalid then
      it.ring.visible = (i = m.index and m.zone = "pics")
      it.ring.blendColor = accent().hex + "FF"
      if i = m.index or m.list[i] = m.avatar then it.pic.opacity = 1 else it.pic.opacity = 0.9
    else if it.ring <> invalid then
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
  if m.bgItems <> invalid and m.step = "pic" then
    for i = 0 to m.bgItems.Count() - 1
      m.bgItems[i].ring.visible = (m.zone = "bgs" and i = m.bgIndex) or (m.zone <> "bgs" and m.bgList[i] = m.bg)
      if m.zone = "bgs" and i = m.bgIndex then m.bgItems[i].ring.blendColor = accent().hex + "FF" else m.bgItems[i].ring.blendColor = "0x3A4655FF"
    end for
    movePic()
  end if
end sub

sub movePic()
  at = -1
  if m.zone = "pics" and m.list[m.index] <> "" then at = m.index
  if at = m.movingAt then return
  m.mover.on = false ' the one it was on gets its still picture back first
  m.movingAt = at
  if at < 0 then return
  m.mover.translation = [(at Mod 9) * 176, Int(at / 9) * 172]
  m.mover.avatar = m.list[at]
  m.mover.ownColor = (m.bg = "")
  m.mover.on = true
end sub

sub onMoving()
  if m.step = "pic" and m.movingAt >= 0 then m.items[m.movingAt].pic.visible = not m.mover.showing
end sub

' The pictures as they'll look: on the background color picked (line art over it), or each with its own color
sub paintPics()
  bgc = avatarBgColor(m.bg)
  for i = 0 to m.items.Count() - 1
    it = m.items[i]
    id = m.list[i]
    if id = "" then
      it.pic.uri = ""
      it.base.visible = true
      if bgc <> "" then
        it.base.blendColor = bgc
        it.shade.visible = true
      else
        c = m.top.args.color
        if c = invalid or c = "" then c = "0x8798ADFF"
        it.base.blendColor = c
        it.shade.visible = false
      end if
    else if bgc <> "" then
      it.base.visible = true
      it.base.blendColor = bgc
      it.shade.visible = true
      it.pic.uri = avatarLineUrl(id)
    else
      it.base.visible = false
      it.shade.visible = false
      it.pic.uri = avatarUrl(id)
    end if
  end for
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.busy then return true
  last = m.items.Count() - 1
  if m.step = "pic" then
    if m.zone = "bgs" then
      ' The row of background colors under the pictures: OK saves it and redraws the pictures on it
      if key = "left" and m.bgIndex > 0 then
        m.bgIndex = m.bgIndex - 1
      else if key = "right" and m.bgIndex < m.bgList.Count() - 1 then
        m.bgIndex = m.bgIndex + 1
      else if key = "up" then
        m.zone = "pics"
        if m.index < 9 then m.index = m.index + 9
        if m.index > last then m.index = last
      else if key = "OK" then
        m.busy = true
        apiCall("bg", "POST", "/api/tv/avatar", { bg: m.bgList[m.bgIndex] })
      else if key = "back" then
        goBack()
      end if
      paint()
      return true
    end if
    ' 9 a row: their letter, then the pictures; down from the last row goes to the colors
    if key = "left" and (m.index Mod 9) > 0 then
      m.index = m.index - 1
    else if key = "right" and m.index < last and (m.index Mod 9) < 8 then
      m.index = m.index + 1
    else if key = "down" and m.index + 9 <= last then
      m.index = m.index + 9
    else if key = "down" then
      m.zone = "bgs"
    else if key = "up" and m.index >= 9 then
      m.index = m.index - 9
    else if key = "OK" then
      choose()
    else if key = "back" then
      goBack()
    end if
    paint()
    return true
  end if
  across = (m.step = "color")
  if (across and key = "left") or (not across and key = "up") then
    if m.index > 0 then m.index = m.index - 1
  else if (across and key = "right") or (not across and key = "down") then
    if m.index < last then m.index = m.index + 1
  else if key = "OK" then
    choose()
  else if key = "back" then
    goBack()
    return true
  else
    return true
  end if
  paint()
  return true
end function

' Back: one question back; on the first, skip the rest (and don't ask for a picture again)
sub goBack()
  if m.at > 0 then
    m.at = m.at - 1
    showStep()
  else if m.fromSettings = true then
    go("back")
  else if m.step = "pic" then
    m.skipAll = true
    m.busy = true
    apiCall("avatar", "POST", "/api/tv/avatar", { avatar: "" })
  else
    finish(false)
  end if
end sub

sub nextStep()
  m.at = m.at + 1
  if m.at >= m.steps.Count() then finish(true) else showStep()
end sub

sub choose()
  if m.step = "pic" then
    pick = m.list[m.index]
    m.busy = true
    apiCall("avatar", "POST", "/api/tv/avatar", { avatar: pick })
  else if m.step = "color" then
    pick = m.list[m.index].id
    if pick = accent().id then
      nextStep()
    else
      m.busy = true
      apiCall("theme", "POST", "/api/tv/theme", { theme: pick })
    end if
  else
    regSet("subs", m.list[m.index].id)
    nextStep()
  end if
end sub

sub finish(answered as boolean)
  if m.fromSettings = true then
    go("back")
    return
  end if
  m.answered = answered and m.welcome
  if not m.welcome then
    go("home")
    return
  end if
  m.busy = true
  apiCall("welcome", "POST", "/api/tv/welcome", {})
end sub

sub handleApi(id as string, r as object)
  m.busy = false
  if id = "bg" then
    if r.ok then
      m.bg = orEmpty(r.data.avatarBg)
      m.global.avatarBg = m.bg
      paintPics()
      paint()
    else
      showToast("Couldn't save the color", errorText(r))
    end if
  else if id = "avatar" then
    if r.ok then
      m.avatar = orEmpty(r.data.avatar)
      m.global.avatar = m.avatar
      if m.skipAll = true then finish(false) else nextStep()
    else
      m.skipAll = false
      showToast("Couldn't save your picture", errorText(r))
    end if
  else if id = "theme" then
    if r.ok then
      ' Repaints the app in the new color; this screen draws the next question in it
      m.picked = r.data.theme
      go("useTheme", { theme: r.data.theme })
      nextStep()
    else
      showToast("Couldn't save your color", errorText(r))
    end if
  else if id = "welcome" then
    ' Even if saving that failed, carry on to Home: at worst they're asked once more next time
    if m.answered = true then showToast("You're all set", "Change your color or picture any time in Settings")
    go("home")
  end if
end sub

' The color just picked (the app's own may not have caught up yet)
function pickedHex() as string
  for each x in themes()
    if m.picked <> invalid and x.id = m.picked then return x.hex
  end for
  return accent().hex
end function
