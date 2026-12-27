sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("tvHead").font = fnt("mono", 26)
  m.top.FindNode("themeHead").font = fnt("mono", 26)
  m.top.FindNode("themeHint").font = fnt("regular", 28)
  m.top.FindNode("foot").font = fnt("regular", 24)
  t = theme()

  ' This TV, as label / value rows
  kind = "Personal"
  if m.global.shared then kind = "Shared"
  ai = CreateObject("roAppInfo")
  rows = m.top.FindNode("rows")
  y = 0
  facts = [["Server", m.global.server], ["This TV", m.global.deviceName], ["Linked as", kind], ["Watching as", orEmpty(m.global.profileName)], ["App version", ai.GetVersion()], ["Server version", orEmpty(m.global.serverVersion)]]
  ' Only for the person whose Immich library it is
  im = { on: "On", off: "Off. Turn on in web Settings > TVs", pin: "Needs a PIN on your profile" }[orEmpty(m.global.immich)]
  if im <> invalid then facts.Push(["Immich", im])
  gap = 72
  if facts.Count() > 6 then gap = 64
  for each r in facts
    lbl(rows, UCase(r[0]), "mono", 22, t.muted, 0, y + 8, 240)
    lbl(rows, r[1], "semibold", 32, t.bright, 250, y, 560)
    y = y + gap
  end for

  ' Theme swatches: a ring round the one in use, a filled box round the one with the focus
  m.themes = themes()
  m.swatches = []
  box_ = m.top.FindNode("swatches")
  for i = 0 to m.themes.Count() - 1
    x = m.themes[i]
    g = box_.CreateChild("Group")
    g.translation = [(i Mod 3) * 200, Int(i / 3) * 170]
    bg = g.CreateChild("Poster")
    bg.uri = "pkg:/images/btn.9.png"
    bg.width = 184
    bg.height = 150
    dot = g.CreateChild("Poster")
    dot.uri = "pkg:/images/pill.9.png"
    dot.width = 56
    dot.height = 56
    dot.translation = [64, 22]
    dot.blendColor = x.hex + "FF"
    if x.id = "cyan" then dot.blendColor = "0x00E4FFFF" ' one step off, so paintAccent doesn't turn it into the theme in use
    name = lbl(g, x.name, "semibold", 28, t.text, 0, 92, 184)
    name.horizAlign = "center"
    m.swatches.Push({ g: g, bg: bg, name: name })
  end for
  m.themeIndex = 0
  for i = 0 to m.themes.Count() - 1
    if m.themes[i].id = accent().id then m.themeIndex = i
  end for

  ' What you can do
  m.choices = []
  m.btns = []
  list = []
  list.Push({ text: "Playback", id: "playback" })
  list.Push({ text: "Picture", id: "picture" })
  if m.global.canRename then list.Push({ text: "Name", id: "name" })
  list.Push({ text: "Home rows", id: "rows" })
  list.Push({ text: "Video quality", id: "quality" })
  list.Push({ text: "Sleep timer", id: "sleep" })
  list.Push({ text: "Your year", id: "year" })
  if m.global.shared then list.Push({ text: "Switch profile", id: "profiles" })
  list.Push({ text: "Unlink this TV", id: "unlink" })
  list.Push({ text: "Change server", id: "changeServer" })
  x = 0
  y = 0
  for each b in list
    n = m.top.FindNode("actions").CreateChild("SbButton")
    n.text = b.text
    ' What doesn't fit goes on a second line
    if x > 0 and x + n.width > 1680 then
      x = 0
      y = 96
    end if
    n.translation = [x, y]
    x = x + n.width + 20
    m.btns.Push(n)
    m.choices.Push(b.id)
  end for
  m.btnIndex = 0
  m.zone = "themes"
  m.global.ObserveField("menuOpen", "paint") ' nothing here is lit while they're in the menu
  paint()
end sub

sub paint()
  t = theme()
  here = m.global.menuOpen <> true
  for i = 0 to m.swatches.Count() - 1
    s = m.swatches[i]
    focused = (here and m.zone = "themes" and i = m.themeIndex)
    current = (m.themes[i].id = accent().id)
    if focused then
      s.bg.uri = "pkg:/images/btn_white.9.png"
      s.bg.blendColor = m.themes[i].hex + "FF"
      s.name.color = t.bg
    else
      s.bg.uri = "pkg:/images/btn.9.png"
      s.bg.blendColor = "0xFFFFFFFF"
      s.name.color = t.text
      if current then s.name.color = t.cyan
    end if
    if current then s.name.text = m.themes[i].name + " *" else s.name.text = m.themes[i].name
  end for
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (here and m.zone = "actions" and i = m.btnIndex)
  end for
end sub

sub onTakeFocus()
  m.top.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "themes" then
    col = m.themeIndex Mod 3
    if key = "left" and col > 0 then
      m.themeIndex = m.themeIndex - 1
    else if key = "right" and col < 2 and m.themeIndex < m.themes.Count() - 1 then
      m.themeIndex = m.themeIndex + 1
    else if key = "down" and m.themeIndex + 3 < m.themes.Count() then
      m.themeIndex = m.themeIndex + 3
    else if key = "down" then
      m.zone = "actions"
    else if key = "up" and m.themeIndex >= 3 then
      m.themeIndex = m.themeIndex - 3
    else if key = "OK" then
      pick = m.themes[m.themeIndex].id
      if pick <> accent().id then apiCall("theme", "POST", "/api/tv/theme", { theme: pick })
    else
      return false
    end if
  else
    if key = "left" and m.btnIndex > 0 then
      m.btnIndex = m.btnIndex - 1
    else if key = "right" and m.btnIndex < m.btns.Count() - 1 then
      m.btnIndex = m.btnIndex + 1
    else if key = "up" and otherLine(-1) >= 0 then
      m.btnIndex = otherLine(-1)
    else if key = "up" then
      m.zone = "themes"
    else if key = "down" and otherLine(1) >= 0 then
      m.btnIndex = otherLine(1)
    else if key = "OK" then
      choice = m.choices[m.btnIndex]
      if choice = "playback" then
        apiCall("me", "GET", "/api/tv/me")
      else if choice = "picture" then
        go("WelcomeScreen", { pic: true, fromSettings: true, avatar: orEmpty(m.global.avatar), avatarBg: orEmpty(m.global.avatarBg), color: m.global.userColor })
      else if choice = "rows" then
        go("HomeRowsScreen", {})
      else if choice = "sleep" then
        openSleepList()
      else if choice = "quality" then
        openQualityList()
      else if choice = "year" then
        go("YearScreen", {})
      else if choice = "name" then
        askName(orEmpty(m.global.profileName), "")
      else if choice = "unlink" or choice = "changeServer" then
        ' Tell SignalBox first, so this TV's keys stop working there too
        m.after = choice
        apiCall("unlink", "POST", "/api/tv/unlink")
      else
        go(choice)
      end if
    else
      return false
    end if
  end if
  paint()
  return true
end function

' The button nearest to this one on the line above (-1) or below (1), or -1 when there's no such line
function otherLine(dir as integer) as integer
  here = m.btns[m.btnIndex]
  mid_ = here.translation[0] + here.width / 2
  best = -1
  bestGap = 99999
  for i = 0 to m.btns.Count() - 1
    b = m.btns[i]
    if (b.translation[1] - here.translation[1]) * dir > 0 then
      gap = Abs(b.translation[0] + b.width / 2 - mid_)
      if gap < bestGap then
        best = i
        bestGap = gap
      end if
    end if
  end for
  return best
end function

' Their own name, typed with Roku's keyboard. The username they sign in with stays the same.
sub askName(text as string, problem as string)
  d = CreateObject("roSGNode", "StandardKeyboardDialog")
  d.title = "Your name"
  d.message = ["Shown on your profile and next to your requests. You still sign in with the same username."]
  if problem <> "" then d.message = [problem]
  d.keyboardDomain = "generic"
  d.text = text
  if d.textEditBox <> invalid then
    d.textEditBox.maxTextLength = 40
    d.textEditBox.cursorPosition = Len(text)
  end if
  d.buttons = ["Save", "Cancel"]
  d.ObserveField("buttonSelected", "onNameButton")
  d.ObserveField("wasClosed", "onNameClosed")
  m.nameDialog = d
  m.top.GetScene().dialog = d
end sub

sub onNameButton()
  d = m.nameDialog
  if d = invalid then return
  choice = d.buttonSelected
  m.typedName = d.text.Trim()
  d.close = true
  m.nameDialog = invalid
  m.top.SetFocus(true)
  if choice <> 0 or m.typedName = "" or m.typedName = m.global.profileName then return
  apiCall("name", "POST", "/api/tv/name", { name: m.typedName })
end sub

sub onNameClosed()
  m.nameDialog = invalid
  m.top.SetFocus(true)
end sub

sub handleApi(id as string, r as object)
  if id = "name" then
    if r.ok then
      m.global.profileName = r.data.name
      showToast("Saved", "You're " + r.data.name + " now")
      go("renamed")
    else
      askName(m.typedName, errorText(r))
    end if
  end if
  if id = "unlink" then go(m.after)
  if id = "me" or id = "play" then
    if not r.ok then
      showToast("Couldn't load playback settings", errorText(r))
      return
    end if
    if r.data.play <> invalid then m.play = r.data.play
    if m.play = invalid then m.play = { skipIntro: "button", skipCredits: "button", autoplay: true, askAfter: 3, previews: true }
    openPlayback()
  end if
  if id = "theme" then
    if r.ok then
      go("theme", { theme: r.data.theme })
    else
      showToast("Couldn't change the theme", errorText(r))
    end if
  end if
end sub

' Playback: skipping intros and credits, the next episode, "Are you still watching?". OK on a line
' moves it to the next choice and saves it for this person (the web follows too).
function playLines() as object
  skip = { button: "Show a Skip button", auto: "Skip by itself", off: "Don't skip" }
  auto = "Plays by itself"
  if m.play.autoplay <> true then auto = "Wait for me"
  ask = "Never"
  if m.play.askAfter > 0 then ask = "After " + m.play.askAfter.ToStr() + " episodes"
  pv = "On"
  if previewsOff() then pv = "Off"
  lines = ["Intros: " + skip[m.play.skipIntro], "Credits: " + skip[m.play.skipCredits], "Next episode: " + auto, "Are you still watching? " + ask, "Trailer previews: " + pv]
  if hasTheme() then
    th = "Off"
    if m.play.themeMusic then th = "On"
    lines.Push("Theme music: " + th)
  end if
  if hasNextBook() then
    book = "Wait for me"
    if m.play.nextBook then book = "Plays by itself"
    lines.Push("Next book in a series: " + book)
  end if
  lines.Push("Done")
  return lines
end function

' Only with Audiobookshelf connected. Old servers don't send nextBook at all.
function hasNextBook() as boolean
  return m.global.canBooks = true and GetInterface(m.play.nextBook, "ifBoolean") <> invalid
end function

' Old servers don't send themeMusic at all
function hasTheme() as boolean
  return GetInterface(m.play.themeMusic, "ifBoolean") <> invalid
end function

' Old servers don't send previews at all
function previewsOff() as boolean
  pv = m.play.previews
  if GetInterface(pv, "ifBoolean") = invalid then return false
  return not pv
end function

sub openPlayback()
  if m.dialog <> invalid then
    m.top.RemoveChild(m.dialog)
    m.dialog = invalid
  end if
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.kicker = "PLAYBACK"
  d.title = "OK changes a line"
  d.markCurrent = false
  d.stacked = true
  if m.playRow = invalid then m.playRow = 0
  d.current = m.playRow
  d.buttons = playLines()
  d.ObserveField("buttonSelected", "onPlayPicked")
  d.ObserveField("closed", "closePlayback")
  m.dialog = d
  m.top.asking = true
  d.SetFocus(true)
end sub

function nextOf(list as object, cur as dynamic) as dynamic
  for i = 0 to list.Count() - 1
    if list[i] = cur then return list[(i + 1) Mod list.Count()]
  end for
  return list[0]
end function

sub onPlayPicked()
  i = m.dialog.buttonSelected
  if i = m.dialog.buttons.Count() - 1 then
    closePlayback()
    return
  end if
  m.playRow = i
  body = {}
  if i = 0 then body.skipIntro = nextOf(["button", "auto", "off"], m.play.skipIntro)
  if i = 1 then body.skipCredits = nextOf(["button", "auto", "off"], m.play.skipCredits)
  if i = 2 then body.autoplay = not (m.play.autoplay = true)
  if i = 3 then body.askAfter = nextOf([3, 4, 5, 8, 0, 2], m.play.askAfter)
  if i = 4 then body.previews = previewsOff()
  if i >= 5 then
    if i = 5 and hasTheme() then body.themeMusic = not m.play.themeMusic else body.nextBook = not m.play.nextBook
  end if
  apiCall("play", "POST", "/api/tv/play", body)
end sub

sub closePlayback()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  m.top.asking = false
  m.playRow = 0
  m.top.SetFocus(true)
end sub

' Sleep timer: for what plays next on this TV. While something plays, Down opens the same list (screens/sleep.brs).
sub openSleepList()
  if m.dialog <> invalid then return
  title = "When should it stop?"
  names = []
  m.sleepMins = []
  if sleepLeft() > 0 then
    title = "Stops in " + minutesWord(sleepMinutes())
    names.Push("Turn it off")
    m.sleepMins.Push(0)
  end if
  for each n in [15, 30, 45, 60, 90]
    names.Push(n.ToStr() + " minutes")
    m.sleepMins.Push(n)
  end for
  p = m.top.CreateChild("SbPicker")
  paintAccent(p)
  p.kicker = "SLEEP TIMER"
  p.title = title
  p.items = names
  p.ObserveField("selected", "onSleepListPicked")
  p.ObserveField("closed", "closePlayback")
  m.dialog = p
  m.top.asking = true
  p.takeFocus = true
end sub

' Video quality on this TV. While something plays, the settings there change the same thing (screens/playmenu.brs).
sub openQualityList()
  if m.dialog <> invalid then return
  m.heights = ["", "2160", "1080", "720", "480"]
  names = [{ title: "Original", value: "" }, { title: "4K", value: "" }, { title: "1080p", value: "" }, { title: "720p", value: "" }, { title: "480p", value: "" }]
  if Instr(1, m.global.caps, "maxHeight=2160") = 0 then ' what a TV gets anyway isn't a choice
    m.heights.Delete(1)
    names.Delete(1)
  end if
  at = 0
  for i = 0 to m.heights.Count() - 1
    if m.heights[i] = regGet("quality") then at = i
  end for
  names[at].value = "Now"
  p = m.top.CreateChild("SbPicker")
  paintAccent(p)
  p.kicker = "VIDEO QUALITY ON THIS TV"
  p.title = "A lower one needs less Wi-Fi"
  p.items = names
  p.current = at
  p.ObserveField("selected", "onQualityListPicked")
  p.ObserveField("closed", "closePlayback")
  m.dialog = p
  m.top.asking = true
  p.takeFocus = true
end sub

sub onQualityListPicked()
  if m.dialog = invalid then return
  pick = m.heights[m.dialog.selected]
  closePlayback()
  if pick <> invalid then regSet("quality", pick)
end sub

sub onSleepListPicked()
  if m.dialog = invalid then return
  mins = m.sleepMins[m.dialog.selected]
  closePlayback()
  if mins = invalid then return
  m.global.sleepEnd = false
  if mins = 0 then
    m.global.sleepAt = 0
    showToast("Sleep timer is off")
  else
    m.global.sleepAt = sleepNow() + mins * 60
    showToast("Sleep timer", "Stops in " + minutesWord(mins))
  end if
end sub
