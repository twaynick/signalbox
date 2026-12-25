sub init()
  m.whoBox = m.top.FindNode("whoBox")
  m.whoLabel = m.top.FindNode("who")
  m.whoLabel.font = fnt("mono", 28)
  m.whoSub = m.top.FindNode("whoSub")
  m.whoSub.font = fnt("mono", 18)
  m.top.FindNode("initial").font = fnt("bold", 30)
  m.signal = m.top.FindNode("signal")
  m.box = m.top.FindNode("box")
  m.signal.font = fnt("mono", 40)
  m.box.font = fnt("mono", 40)
  m.railDefs = []
  m.railNodes = []
  m.railIndex = 0
  m.railWasOpen = false
  m.hadFocus = false
  ' Whether it's open is always asked of the real focus, so the menu and the page can't both think they're in charge
  m.top.ObserveField("focusedChild", "onFocusMoved")
  ' A new picture, color or name from Settings shows here right away
  m.global.ObserveField("avatar", "paintFace")
  m.global.ObserveField("avatarBg", "paintFace")
  m.global.ObserveField("userColor", "paintFace")
  m.global.ObserveField("profileName", "paintFace")
end sub

sub build()
  if m.whoHi <> invalid then m.whoBox.RemoveChild(m.whoHi)
  m.whoHi = invalid
  ' The menu: Home, Search, Watchlist, Library, (Music), (Photos), (Downloads), Settings.
  ' On a shared TV the name in the bottom corner comes last: it's the switch-profile button.
  m.railDefs = [{ id: "home", icon: "nav_home", name: "Home" }, { id: "search", icon: "nav_search", name: "Search" }, { id: "list", icon: "nav_list", name: "Watchlist" }, { id: "library", icon: "nav_library", name: "Library" }]
  if m.global.canMusic = true then m.railDefs.Push({ id: "music", icon: "nav_music", name: "Music" })
  if m.global.canBooks = true then m.railDefs.Push({ id: "books", icon: "nav_book", name: "Books" })
  if m.global.canPhotos = true or m.global.immich = "on" then m.railDefs.Push({ id: "photos", icon: "nav_photo", name: "Photos" })
  ' Downloads: only for an admin on their own TV (SignalBox says so in /api/tv/me)
  if m.global.canDownloads = true then m.railDefs.Push({ id: "downloads", icon: "nav_download", name: "Downloads" })
  m.railDefs.Push({ id: "settings", icon: "nav_gear", name: "Settings" })
  items = m.top.FindNode("railItems")
  items.RemoveChildrenIndex(items.GetChildCount(), 0)
  m.railNodes = []
  ' With Music and Photos the menu is longer: closer together, so Settings stays clear of the name below
  railStep = 100
  if m.railDefs.Count() > 7 then railStep = 88
  if m.railDefs.Count() > 8 then railStep = 82
  for i = 0 to m.railDefs.Count() - 1
    g = items.CreateChild("Group")
    g.translation = [0, i * railStep]
    hi = g.CreateChild("Poster")
    hi.uri = accentImg("btn_focus")
    hi.width = 88
    hi.height = 80
    hi.visible = false
    ic = g.CreateChild("Poster")
    ic.uri = "pkg:/images/" + m.railDefs[i].icon + ".png"
    ic.width = 44
    ic.height = 44
    ic.translation = [22, 18]
    lb = g.CreateChild("Label")
    lb.font = fnt("mono", 28)
    lb.text = UCase(m.railDefs[i].name)
    lb.translation = [96, 0]
    lb.height = 80
    lb.vertAlign = "center"
    lb.visible = false
    m.railNodes.Push({ hi: hi, icon: ic, label: lb })
  end for
  paintFace()
  if m.global.shared = true then
    ' A highlight behind the picture and the name, and "SWITCH PROFILE" under the name
    hi = CreateObject("roSGNode", "Poster")
    hi.uri = accentImg("btn_focus")
    hi.width = 388
    hi.height = 84
    hi.visible = false
    m.whoBox.InsertChild(hi, 0)
    m.whoHi = hi
    m.railDefs.Push({ id: "profiles", who: true })
    m.railNodes.Push({ hi: hi, who: true })
  end if
  m.signal.color = theme().bright
  m.box.color = theme().cyan
  m.box.translation = [m.signal.translation[0] + m.signal.localBoundingRect().width, m.signal.translation[1]]
  m.top.fanart = ""
  toSection()
  paintRail()
end sub

sub toSection()
  m.railIndex = 0
  for i = 0 to m.railDefs.Count() - 1
    if m.railDefs[i].id = m.top.section then m.railIndex = i
  end for
end sub

sub onSection()
  toSection()
  paintRail()
end sub

sub onFanart()
  m.top.FindNode("glassShut").uri = glassUrl(m.top.fanart, 104)
  m.top.FindNode("glassOpen").uri = glassUrl(m.top.fanart, 404)
end sub

sub onFocusMoved()
  open = m.top.HasFocus()
  if open = m.hadFocus then return
  m.hadFocus = open
  ' Pages look at this before they take the focus for something that just loaded
  m.global.menuOpen = open
  if open then toSection()
  paintRail()
end sub

sub paintRail()
  t = theme()
  open = m.top.HasFocus()
  m.quiet = "0xD3DEEAFF" ' brighter than the usual grey: a picture shows through behind it
  if open <> m.railWasOpen then
    m.railWasOpen = open
    into = 0.0
    if open then into = 1.0
    anim = m.top.FindNode("railAnim")
    anim.control = "stop"
    m.top.FindNode("railOpenO").keyValue = [m.top.FindNode("railOpen").opacity, into]
    m.top.FindNode("railShutO").keyValue = [m.top.FindNode("railShut").opacity, 1.0 - into]
    anim.control = "start"
  end if
  paintWho(open)
  for i = 0 to m.railNodes.Count() - 1
    n = m.railNodes[i]
    on = open and i = m.railIndex
    if n.who <> true then
      n.hi.visible = on
      if open then n.hi.width = 388 else n.hi.width = 88
      n.label.visible = open
      if on then
        n.icon.blendColor = t.bg
        n.label.color = t.bg
      else if m.railDefs[i].id = m.top.section then
        n.icon.blendColor = t.cyan
        n.label.color = t.cyan
      else
        n.icon.blendColor = m.quiet
        n.label.color = m.quiet
      end if
    end if
  end for
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "up" or key = "down" then
    if key = "up" and m.railIndex > 0 then
      m.railIndex = m.railIndex - 1
    else if key = "down" and m.railIndex < m.railNodes.Count() - 1 then
      m.railIndex = m.railIndex + 1
    end if
    paintRail()
    m.top.lookingAt = m.railDefs[m.railIndex].id
  else if key = "right" or key = "options" or key = "back" then
    m.top.closed = true
  else if key = "OK" then
    m.top.picked = m.railDefs[m.railIndex].id
  else
    ' Play/Pause, >> and << still run the music
    return key <> "play" and key <> "fastforward" and key <> "rewind"
  end if
  return true
end function

' Whose TV this is: their picture in the bottom corner, with the name beside it while the menu is open.
' On a shared TV that's the last item in the menu, and it switches profiles.
sub paintWho(open as boolean)
  t = theme()
  shared = m.whoHi <> invalid
  on = open and shared and m.railIndex = m.railNodes.Count() - 1
  if shared then m.whoHi.visible = on
  m.whoLabel.visible = open
  m.whoSub.visible = open and shared
  if shared then m.whoLabel.translation = [96, 8] else m.whoLabel.translation = [96, 22]
  col = m.quiet
  if on then col = t.bg
  m.whoLabel.color = col
  m.whoSub.color = col
end sub

' Their picture (on the background they picked for it), or else the first letter of their name on their color
sub paintFace()
  who = orEmpty(m.global.profileName)
  m.whoLabel.text = UCase(who)
  bg = avatarBgColor(m.global.avatarBg)
  pic = m.top.FindNode("pic")
  has = orEmpty(m.global.avatar) <> ""
  if has then
    if bg <> "" then pic.uri = avatarLineUrl(m.global.avatar) else pic.uri = avatarUrl(m.global.avatar)
  end if
  pic.visible = has
  face = m.top.FindNode("face")
  if bg <> "" then
    face.blendColor = bg
  else if orEmpty(m.global.userColor) <> "" then
    face.blendColor = m.global.userColor
  end if
  face.visible = who <> "" and (bg <> "" or not has)
  m.top.FindNode("shade").visible = who <> "" and bg <> ""
  initial = m.top.FindNode("initial")
  initial.text = UCase(Left(who, 1))
  initial.visible = not has
end sub
