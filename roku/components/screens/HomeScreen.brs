sub init()
  t = theme()
  m.top.FindNode("heroKicker").font = fnt("mono", 26)
  m.top.FindNode("heroTitle").font = fnt("bold", 76)
  m.top.FindNode("heroMeta").font = fnt("regular", 28)
  m.top.FindNode("heroText").font = fnt("regular", 30)
  m.top.FindNode("empty").font = fnt("regular", 32)
  m.top.FindNode("who").font = fnt("mono", 22)
  m.rows = m.top.FindNode("rows")
  m.rows.rowLabelFont = fnt("mono", 26)
  m.rows.ObserveField("rowItemFocused", "onItemFocused")
  m.rows.ObserveField("rowItemSelected", "onItemSelected")
  m.refresh = m.top.FindNode("refresh")
  m.refresh.ObserveField("fire", "load")

  ' The rail: Home, Search, My list, Library, (Who's watching), Settings
  m.railDefs = [{ id: "home", icon: "nav_home" }, { id: "search", icon: "nav_search" }, { id: "list", icon: "nav_list" }, { id: "library", icon: "nav_movies" }]
  if m.global.shared then m.railDefs.Push({ id: "profiles", icon: "nav_profile" })
  m.railDefs.Push({ id: "settings", icon: "nav_gear" })
  items = m.top.FindNode("railItems")
  m.railNodes = []
  for i = 0 to m.railDefs.Count() - 1
    g = items.CreateChild("Group")
    g.translation = [0, i * 104]
    hi = g.CreateChild("Poster")
    hi.uri = "pkg:/images/box.9.png"
    hi.width = 80
    hi.height = 80
    hi.blendColor = "0x00E5FF22"
    hi.visible = false
    ic = g.CreateChild("Poster")
    ic.uri = "pkg:/images/" + m.railDefs[i].icon + ".png"
    ic.width = 48
    ic.height = 48
    ic.translation = [16, 16]
    ic.blendColor = t.muted
    m.railNodes.Push({ hi: hi, icon: ic })
  end for
  m.railIndex = 0
  m.inRail = false
  paintRail()
  who = m.global.profileName
  if who = invalid then who = ""
  m.top.FindNode("who").text = UCase(Left(who, 8))
end sub

sub onTakeFocus()
  if m.inRail then
    m.top.SetFocus(true)
  else if m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then
    m.rows.SetFocus(true)
  else
    ' Nothing to show yet: hold the focus here until the rows arrive
    m.top.SetFocus(true)
  end if
  if m.loaded <> true then
    m.loaded = true
    load()
    m.refresh.control = "start"
  end if
end sub
sub onResumed()
  load()
end sub
sub onLeaving()
  m.refresh.control = "stop"
end sub

sub load()
  if not m.top.visible then return ' another screen is on top; refresh when we're back
  apiCall("home", "GET", "/api/tv/home")
end sub

sub handleApi(id as string, r as object)
  if id <> "home" then return
  ' The first Home answer (rows or an error) means the app has finished starting
  if m.global.launched <> true then
    m.global.launched = true
    m.top.signalBeacon("AppLaunchComplete")
  end if
  if r.status = 401 then
    go("unlink")
    return
  end if
  if not r.ok then
    m.top.FindNode("empty").text = errorText(r)
    return
  end if
  d = r.data
  root = CreateObject("roSGNode", "ContentNode")
  m.rowKinds = []
  if d.continue.Count() > 0 then
    row = root.CreateChild("ContentNode")
    row.title = "CONTINUE WATCHING"
    for each x in d.continue
      sub_ = x.detail
      if x.up = true then sub_ = "Up next · " + x.detail
      item(row, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, kind: "play", playKind: x.kind, sid: x.id.ToStr(), pct: x.pct, fanart: orEmpty(x.fanart), text: "" })
    end for
  end if
  if d.myList.Count() > 0 then
    row = root.CreateChild("ContentNode")
    row.title = "MY LIST"
    for each x in d.myList
      item(row, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: x.label, kind: "list", sid: x.id.ToStr(), pct: x.pct, badge: x.label, badgeColor: stateColor(x.state), fanart: "", text: x.why })
    end for
  end if
  addRow(root, "RECENTLY ADDED MOVIES", d.movies, "movie")
  addRow(root, "RECENTLY ADDED SHOWS", d.shows, "show")
  ' Keep the focus where it was when only the numbers changed
  focus = m.rows.rowItemFocused
  m.rows.content = root
  if focus <> invalid and focus.Count() = 2 and focus[0] < root.GetChildCount() then m.rows.jumpToRowItem = focus
  empty = m.top.FindNode("empty")
  if root.GetChildCount() = 0 then
    empty.text = "Nothing here yet. Connect Radarr and Sonarr in SignalBox on the web, then come back."
  else
    empty.text = ""
    if not m.inRail and m.top.visible and not m.rows.IsInFocusChain() then m.rows.SetFocus(true)
  end if
end sub

sub addRow(root as object, title as string, list as object, kind as string)
  if list = invalid or list.Count() = 0 then return
  row = root.CreateChild("ContentNode")
  row.title = title
  for each x in list
    y = ""
    if x.year <> invalid then y = x.year.ToStr()
    item(row, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: y, kind: kind, sid: x.id.ToStr(), pct: 0, fanart: orEmpty(x.fanart), text: orEmpty(x.overview) })
  end for
end sub

function focusedItem() as object
  f = m.rows.rowItemFocused
  if f = invalid or m.rows.content = invalid then return invalid
  row = m.rows.content.GetChild(f[0])
  if row = invalid then return invalid
  return row.GetChild(f[1])
end function

sub onItemFocused()
  x = focusedItem()
  if x = invalid then return
  row = m.rows.content.GetChild(m.rows.rowItemFocused[0])
  m.top.FindNode("heroKicker").text = row.title
  m.top.FindNode("heroTitle").text = x.title
  m.top.FindNode("heroMeta").text = x.ShortDescriptionLine1
  m.top.FindNode("heroText").text = x.text
  bd = m.top.FindNode("backdrop")
  if x.fanart <> invalid and x.fanart <> "" then
    bd.uri = mediaUrl(x.fanart)
  else
    bd.uri = ""
  end if
end sub

sub onItemSelected()
  x = focusedItem()
  if x = invalid then return
  if x.kind = "play" then
    go("PlayerScreen", { kind: x.playKind, id: x.sid })
  else if x.kind = "list" then
    go("MyListScreen", {})
  else
    go("DetailsScreen", { kind: x.kind, id: x.sid })
  end if
end sub

sub paintRail()
  t = theme()
  for i = 0 to m.railNodes.Count() - 1
    on = m.inRail and i = m.railIndex
    m.railNodes[i].hi.visible = on
    if on then
      m.railNodes[i].icon.blendColor = t.cyan
    else if i = 0 then
      m.railNodes[i].icon.blendColor = t.bright
    else
      m.railNodes[i].icon.blendColor = t.muted
    end if
  end for
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if not m.inRail and not m.rows.IsInFocusChain() then
    ' Rows haven't arrived yet: the rail is the only thing to use
    if key = "left" or key = "up" or key = "down" then
      m.inRail = true
      paintRail()
      return true
    end if
    return false
  end if
  if m.inRail then
    if key = "up" and m.railIndex > 0 then
      m.railIndex = m.railIndex - 1
    else if key = "down" and m.railIndex < m.railNodes.Count() - 1 then
      m.railIndex = m.railIndex + 1
    else if key = "right" and m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then
      m.inRail = false
      m.rows.SetFocus(true)
    else if key = "OK" then
      openRail(m.railDefs[m.railIndex].id)
    else
      return key <> "back"
    end if
    paintRail()
    return true
  end if
  ' Left from the first poster (or the * button) opens the rail
  if key = "left" or key = "options" then
    m.inRail = true
    m.railIndex = 0
    m.top.SetFocus(true)
    paintRail()
    return true
  end if
  return false
end function

sub openRail(id as string)
  if id = "home" then
    m.inRail = false
    if m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then m.rows.SetFocus(true)
  else if id = "search" then
    go("SearchScreen", {})
  else if id = "list" then
    go("MyListScreen", {})
  else if id = "library" then
    go("LibraryScreen", {})
  else if id = "profiles" then
    go("profiles")
  else if id = "settings" then
    go("SettingsScreen", {})
  end if
end sub
