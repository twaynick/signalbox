sub init()
  t = theme()
  m.top.FindNode("heroKicker").font = fnt("mono", 26)
  m.top.FindNode("heroTitle").font = fnt("bold", 76)
  m.top.FindNode("heroMeta").font = fnt("regular", 28)
  m.top.FindNode("heroText").font = fnt("regular", 30)
  m.top.FindNode("empty").font = fnt("regular", 32)
  m.top.FindNode("who").font = fnt("mono", 20)
  m.rows = m.top.FindNode("rows")
  m.rows.rowLabelFont = fnt("mono", 26)
  m.rows.ObserveField("rowItemFocused", "onItemFocused")
  m.rows.ObserveField("rowItemSelected", "onItemSelected")
  m.refresh = m.top.FindNode("refresh")
  m.refresh.ObserveField("fire", "load")
  ' Trailer previews behind Home, like on the title pages
  m.preview = m.top.FindNode("preview")
  m.preview.ObserveField("state", "onPreviewState")
  m.hpTimer = m.top.FindNode("hpTimer")
  m.hpTimer.ObserveField("fire", "askHomePreview")
  m.wantKey = ""
  m.playKey = ""
  m.doneKey = ""
  m.top.ObserveField("visible", "onHomeVisible")

  ' The menu: Home, Search, Watchlist, Library, (Music), (Photos), (Downloads), Settings.
  ' On a shared TV the name in the bottom corner comes last: it's the switch-profile button.
  m.railDefs = [{ id: "home", icon: "nav_home", name: "Home" }, { id: "search", icon: "nav_search", name: "Search" }, { id: "list", icon: "nav_list", name: "Watchlist" }, { id: "library", icon: "nav_library", name: "Library" }]
  if m.global.canMusic = true then m.railDefs.Push({ id: "music", icon: "nav_music", name: "Music" })
  if m.global.canBooks = true then m.railDefs.Push({ id: "books", icon: "nav_book", name: "Books" })
  if m.global.canPhotos = true or m.global.immich = "on" then m.railDefs.Push({ id: "photos", icon: "nav_photo", name: "Photos" })
  ' Downloads: only for an admin on their own TV (SignalBox says so in /api/tv/me)
  if m.global.canDownloads = true then m.railDefs.Push({ id: "downloads", icon: "nav_download", name: "Downloads" })
  m.railDefs.Push({ id: "settings", icon: "nav_gear", name: "Settings" })
  m.rail = m.top.FindNode("rail")
  items = m.top.FindNode("railItems")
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
  who = m.global.profileName
  if who = invalid then who = ""
  m.whoName = UCase(who)
  m.whoLabel = m.top.FindNode("who")
  m.whoLabel.text = UCase(Left(who, 8))
  if m.global.shared = true then
    ' A highlight behind the name, and "SWITCH PROFILE" under it while the menu is open
    wb = m.top.FindNode("whoBox")
    hi = wb.CreateChild("Poster")
    hi.uri = accentImg("btn_focus")
    hi.width = 88
    hi.height = 96
    hi.visible = false
    wb.InsertChild(hi, 0)
    m.whoSub = m.top.FindNode("whoSub")
    m.whoSub.font = fnt("mono", 18)
    m.railDefs.Push({ id: "profiles", who: true })
    m.railNodes.Push({ hi: hi, who: true })
  end if
  m.railIndex = 0
  m.railWasOpen = false
  paintRail()
end sub

' Whether the menu has the focus. Always asked of the real focus, never remembered separately,
' so the menu and the rows can't both think they're in charge.
function inRail() as boolean
  return m.rail.HasFocus()
end function

sub openMenu()
  m.rail.SetFocus(true)
  paintRail()
end sub

' The rows, or, while they're still loading, the screen itself (the menu only opens when asked)
sub closeMenu()
  if m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then
    m.rows.SetFocus(true)
  else
    m.top.SetFocus(true)
  end if
  paintRail()
end sub

sub onTakeFocus()
  if m.menuWanted = true then
    openMenu()
  else
    ' Back from another screen: the rows (or the menu while they're still loading)
    closeMenu()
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
  stopHomePreview()
end sub

sub load()
  if not m.top.visible then return ' another screen is on top; refresh when we're back
  apiCall("home", "GET", "/api/tv/home")
end sub

sub handleApi(id as string, r as object)
  if id = "hpreview" then
    onHomePreview(r)
    return
  end if
  if id <> "home" then return
  ' The first Home answer (rows or an error) means the app has finished starting
  ' (unless a deep link is about to play something: then the player sends it)
  if m.global.launched <> true and m.global.launchToPlayer <> true then
    m.global.launched = true
    ' With the startup logo still up, the launch is done when that goes (MainScene says so)
    if m.global.splash <> true then m.top.signalBeacon("AppLaunchComplete")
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
  showAlerts(d.alerts)
  ' Nothing changed since the last look: leave the rows (and the focus) exactly as they are
  sig = FormatJson(d)
  if sig = m.lastSig then return
  m.lastSig = sig
  root = CreateObject("roSGNode", "ContentNode")
  m.rowKinds = []
  if d.continue.Count() > 0 then
    row = root.CreateChild("ContentNode")
    row.title = "CONTINUE WATCHING"
    for each x in d.continue
      sub_ = x.detail
      if x.up = true then sub_ = "Up next · " + x.detail
      kick = "CONTINUE WATCHING"
      if x.up = true then kick = "UP NEXT"
      ' OK opens the movie or episode's page (like Plex); the remote's Play button plays it straight away.
      ' pageKind and pageId are the movie or show, for the trailer behind Home
      pageKind = "movie"
      pageId = x.id.ToStr()
      if x.kind = "episode" and x.seriesId <> invalid then
        pageKind = "show"
        pageId = x.seriesId.ToStr()
      end if
      item(row, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, kind: "play", playKind: x.kind, sid: x.id.ToStr(), pageKind: pageKind, pageId: pageId, pct: x.pct, fanart: orEmpty(x.fanart), text: orEmpty(x.overview), kicker: kick })
    end for
  end if
  addRow(root, "RECENTLY ADDED MOVIES", d.movies, "movie")
  addRow(root, "RECENTLY ADDED SHOWS", d.shows, "show")
  ' Your Watchlist after what's new (Tanner: Continue watching, then the two Recently added rows, then Watchlist)
  if d.myList.Count() > 0 then
    row = root.CreateChild("ContentNode")
    row.title = "WATCHLIST"
    for each x in d.myList
      kick = "ON YOUR WATCHLIST"
      if orEmpty(x.from) <> "" then kick = "ON YOUR " + UCase(x.from)
      item(row, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: x.label, kind: "list", sid: x.id.ToStr(), pct: x.pct, badge: x.label, badgeColor: stateColor(x.state), fanart: "", text: orEmpty(x.why), kicker: kick })
    end for
  end if
  ' Audiobooks they've started, here or on the web (servers before 0.85 don't send them)
  if d.listening <> invalid and d.listening.Count() > 0 then
    row = root.CreateChild("ContentNode")
    row.title = "CONTINUE LISTENING"
    for each x in d.listening
      left_ = ""
      if x.left <> invalid then left_ = minutesText(x.left) + " left"
      bookTile(row, x, { kind: "book", fanart: "", text: left_, kicker: "CONTINUE LISTENING", square: true })
    end for
  end if
  ' Popular right now, in the library or not (servers before 0.64 don't send it)
  if d.trending <> invalid and d.trending.Count() > 0 then
    row = root.CreateChild("ContentNode")
    row.title = "TRENDING"
    for each x in d.trending
      sub_ = "Movie"
      if x.type = "show" then sub_ = "Show"
      if x.year <> invalid then sub_ = x.year.ToStr() + " · " + sub_
      badge = ""
      badgeColor = theme().amber
      if x.hasFile = true then
        badge = "Watch"
        badgeColor = theme().green
      else if x.libraryId <> invalid then
        badge = "Tracked"
      else if x.listed = true then
        badge = "On Watchlist"
      end if
      item(row, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, kind: "trend", mkind: x.type, ext: x.extId.ToStr(), lib: orEmpty(x.libraryId), badge: badge, badgeColor: badgeColor, pct: 0, fanart: orEmpty(x.fanart), text: orEmpty(x.overview), kicker: "TRENDING" })
    end for
  end if
  ' Newest albums (when Navidrome is connected): square covers, OK opens the album
  if d.music <> invalid and d.music.Count() > 0 then
    row = root.CreateChild("ContentNode")
    row.title = "RECENTLY ADDED MUSIC"
    for each a in d.music
      sub_ = orEmpty(a.artist)
      if a.year <> invalid and a.year > 0 then sub_ = sub_ + " · " + a.year.ToStr()
      item(row, { title: a.title, HDPosterUrl: mediaUrl(a.cover), ShortDescriptionLine1: sub_, kind: "album", sid: a.id, pct: 0, fanart: "", text: "", kicker: "NEW MUSIC", square: true })
    end for
  end if
  ' Keep the focus where it was when only the numbers changed
  wasMenu = inRail()
  focus = m.rows.rowItemFocused
  m.rows.content = root
  if focus <> invalid and focus.Count() = 2 and focus[0] < root.GetChildCount() then m.rows.jumpToRowItem = focus
  empty = m.top.FindNode("empty")
  if root.GetChildCount() = 0 then
    empty.text = "Nothing here yet. Connect Radarr and Sonarr in SignalBox on the web, then come back."
    if m.top.visible and not wasMenu and m.global.splash <> true then m.top.SetFocus(true)
  else
    empty.text = ""
    if m.top.visible and m.global.splash <> true then
      if wasMenu then
        openMenu()
      else if not m.rows.IsInFocusChain() then
        m.rows.SetFocus(true)
      end if
    end if
  end if
end sub

'  Things that need an admin (only sent to an admin's own TV): a toast, once for each new set of alerts
sub showAlerts(list as dynamic)
  if list = invalid or Type(list) <> "roArray" then return
  k = ""
  for each a in list
    k = k + orEmpty(a.key) + "|"
  end for
  if k = m.global.alertsSeen then return
  m.global.alertsSeen = k
  if list.Count() = 0 then return
  first = list[0]
  text = orEmpty(first.title)
  if list.Count() > 1 then text = text + " (+" + (list.Count() - 1).ToStr() + " more)"
  level = "warn"
  if Left(orEmpty(first.key), 5) = "down:" then level = "bad"
  showToast(text, orEmpty(first.detail), level)
end sub

sub addRow(root as object, title as string, list as object, kind as string)
  if list = invalid or list.Count() = 0 then return
  row = root.CreateChild("ContentNode")
  row.title = title
  for each x in list
    y = ""
    if x.year <> invalid then y = x.year.ToStr()
    kick = "MOVIE"
    if kind = "show" then kick = "SHOW"
    item(row, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: y, kind: kind, sid: x.id.ToStr(), pct: 0, fanart: orEmpty(x.fanart), text: orEmpty(x.overview), kicker: kick })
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
  m.top.FindNode("heroKicker").text = orEmpty(x.kicker)
  m.top.FindNode("heroTitle").text = x.title
  m.top.FindNode("heroMeta").text = x.ShortDescriptionLine1
  m.top.FindNode("heroText").text = x.text
  bd = m.top.FindNode("backdrop")
  if x.fanart <> invalid and x.fanart <> "" then
    bd.uri = mediaUrl(x.fanart)
    m.top.FindNode("glassShut").uri = glassUrl(x.fanart, 104)
    m.top.FindNode("glassOpen").uri = glassUrl(x.fanart, 404)
  else
    bd.uri = ""
    m.top.FindNode("glassShut").uri = ""
    m.top.FindNode("glassOpen").uri = ""
  end if
  queuePreview(previewKey(x))
end sub

' ---------- Trailer previews: stay on a poster for a few seconds and its trailer plays behind the page ----------

function hpId(v as dynamic) as string
  if v = invalid then return ""
  if GetInterface(v, "ifString") <> invalid then return v
  if GetInterface(v, "ifInt") <> invalid or GetInterface(v, "ifFloat") <> invalid then return Int(v).ToStr()
  return ""
end function

' "movie/12" or "show/3" for a title in the library, "" for anything else (albums, the Watchlist tile, titles not added)
function previewKey(x as object) as string
  kind = ""
  id = ""
  if x.kind = "movie" or x.kind = "show" then
    kind = x.kind
    id = hpId(x.sid)
  else if x.kind = "play" then
    kind = hpId(x.pageKind)
    id = hpId(x.pageId)
  else if x.kind = "trend" then
    kind = hpId(x.mkind)
    id = hpId(x.lib)
  end if
  if (kind <> "movie" and kind <> "show") or id = "" or id = "0" then return ""
  return kind + "/" + id
end function

sub queuePreview(key as string)
  if key <> "" and key = m.playKey then return ' the same title (the rows were refreshed): keep playing
  if key <> "" and key = m.doneKey then return ' already played through on this title
  m.doneKey = ""
  stopHomePreview()
  m.wantKey = key
  if key <> "" and m.top.visible then m.hpTimer.control = "start"
end sub

sub askHomePreview()
  if m.wantKey = "" or not m.top.visible or soundOn() then return
  m.askKey = m.wantKey
  q = ""
  if m.global.caps <> invalid then q = "?" + m.global.caps
  apiCall("hpreview", "GET", "/api/tv/preview/" + m.wantKey + q)
end sub

sub onHomePreview(r as object)
  if not r.ok or r.data = invalid or r.data.url = invalid then return
  if m.askKey <> m.wantKey or not m.top.visible or soundOn() then return ' moved on meanwhile
  c = CreateObject("roSGNode", "ContentNode")
  c.url = mediaUrl(r.data.url)
  if r.data.streamFormat <> invalid then c.streamFormat = r.data.streamFormat
  m.playKey = m.wantKey
  m.preview.content = c
  m.preview.mute = false
  m.preview.opacity = 0
  m.preview.visible = true
  m.preview.control = "play"
end sub

sub onPreviewState()
  st = m.preview.state
  if st = "playing" and m.preview.opacity = 0 then
    m.top.FindNode("pvFade").control = "start"
  else if st = "error" or st = "finished" then
    ' Once through, then back to the picture; it doesn't start again until another title is picked
    m.doneKey = m.playKey
    stopHomePreview()
  end if
end sub

sub stopHomePreview()
  m.hpTimer.control = "stop"
  m.playKey = ""
  if m.preview.visible then
    m.top.FindNode("pvFade").control = "stop"
    m.preview.control = "stop"
    m.preview.content = invalid
    m.preview.visible = false
    m.preview.opacity = 0
  end if
end sub

' Another screen on top: the preview stops, and starts again on the way back
sub onHomeVisible()
  if m.top.visible then
    if m.wantKey <> "" and m.playKey = "" then m.hpTimer.control = "start"
  else
    stopHomePreview()
  end if
end sub

sub onItemSelected()
  x = focusedItem()
  if x = invalid then return
  if x.kind = "play" then
    go("DetailsScreen", { kind: x.playKind, id: x.sid })
  else if x.kind = "list" then
    go("MyListScreen", {})
  else if x.kind = "book" then
    go("BookScreen", { id: x.sid })
  else if x.kind = "album" then
    go("AlbumScreen", { id: x.sid })
  else if x.kind = "trend" then
    ' In the library: its page. Not yet: the same kind of page, with Add to Watchlist and the trailer.
    if x.lib <> "" then
      go("DetailsScreen", { kind: x.mkind, id: x.lib })
    else
      go("TitleScreen", { kind: x.mkind, ext: x.ext })
    end if
  else
    go("DetailsScreen", { kind: x.kind, id: x.sid })
  end if
end sub

sub paintRail()
  t = theme()
  open = inRail()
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
  for i = 0 to m.railNodes.Count() - 1
    n = m.railNodes[i]
    on = open and i = m.railIndex
    if n.who = true then
      paintWho(on, open)
    else
      n.hi.visible = on
      if open then n.hi.width = 380 else n.hi.width = 88
      n.label.visible = open
      if on then
        n.icon.blendColor = t.bg
        n.label.color = t.bg
      else if i = 0 then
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
  if inRail() then
    ' In the menu, every key belongs to the menu
    if key = "up" then
      if m.railIndex > 0 then m.railIndex = m.railIndex - 1
    else if key = "down" then
      if m.railIndex < m.railNodes.Count() - 1 then m.railIndex = m.railIndex + 1
    else if key = "right" or key = "options" then
      closeMenu()
      return true
    else if key = "OK" then
      openRail(m.railDefs[m.railIndex].id)
      return true
    else if key = "back" then
      if m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then
        closeMenu()
        return true
      end if
      return false ' let Back leave the app from an empty Home
    else
      return true
    end if
    paintRail()
    return true
  end if
  ' Play on a Continue watching poster: pick up right where you left off, without the page
  if key = "play" and m.rows.IsInFocusChain() then
    x = focusedItem()
    if x <> invalid and x.kind = "play" then
      go("PlayerScreen", { kind: x.playKind, id: x.sid })
      return true
    end if
  end if
  ' Left from the first poster in a row, or the * button, opens the menu
  ' (and while the rows are still loading, any arrow does)
  rowsUp = m.rows.IsInFocusChain()
  if key = "left" or key = "options" or (not rowsUp and (key = "up" or key = "down" or key = "right")) then
    m.railIndex = 0
    openMenu()
    return true
  end if
  return false
end function

sub openRail(id as string)
  if id = "home" then
    closeMenu()
    return
  end if
  ' Come back to the rows, not the menu, after the other screen
  m.menuWanted = false
  if id = "search" then
    go("SearchScreen", {})
  else if id = "list" then
    go("MyListScreen", {})
  else if id = "library" then
    go("LibraryScreen", {})
  else if id = "profiles" then
    go("profiles")
  else if id = "downloads" then
    go("DownloadsScreen", {})
  else if id = "music" then
    go("MusicScreen", {})
  else if id = "books" then
    go("BooksScreen", {})
  else if id = "photos" then
    go("PhotosScreen", {})
  else if id = "settings" then
    go("SettingsScreen", {})
  end if
end sub

' The name in the bottom corner (shared TVs): focusable as the last menu item, it switches profiles
sub paintWho(on as boolean, open as boolean)
  t = theme()
  n = m.railNodes[m.railNodes.Count() - 1]
  n.hi.visible = on
  if open then
    n.hi.width = 380
    m.whoLabel.width = 340
    m.whoLabel.horizAlign = "left"
    m.whoLabel.translation = [44, 14]
    m.whoLabel.text = Left(m.whoName, 16)
  else
    n.hi.width = 88
    m.whoLabel.width = 128
    m.whoLabel.horizAlign = "center"
    m.whoLabel.translation = [-20, 34]
    m.whoLabel.text = Left(m.whoName, 8)
  end if
  m.whoSub.visible = open
  if on then
    m.whoLabel.color = t.bg
    m.whoSub.color = t.bg
  else
    m.whoLabel.color = m.quiet
    m.whoSub.color = m.quiet
  end if
end sub
