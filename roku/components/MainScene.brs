' The app's root: decides the first screen, moves between screens, and shows pop-up notes.

sub init()
  m.global.AddFields({ server: "", token: "", mediaKey: "", profileId: "", profileName: "", shared: false, canDownloads: false, canReleases: false, canRename: false, releasesWhy: "", serverVersion: "", canMusic: false, canBooks: false, canPhotos: false, immich: "", theme: "cyan", avatar: "", avatarBg: "", userColor: "", toast: {}, alertsSeen: "", launched: false, splash: true, menuOpen: false, npUp: false, launchToPlayer: false, autoChain: 0, sleepAt: 0, sleepEnd: false, audioLang: "" })
  m.reg = CreateObject("roRegistrySection", "signalbox")
  m.global.server = readReg("server")
  m.global.token = readReg("token")
  m.global.mediaKey = readReg("mediaKey")
  m.global.shared = readReg("shared") = "1"
  if readReg("theme") <> "" then m.global.theme = readReg("theme")
  setPalette()
  m.stack = []
  m.screens = m.top.FindNode("screens")
  m.menu = m.top.FindNode("menu")
  m.menu.ObserveField("picked", "onMenuPicked")
  m.menu.ObserveField("lookingAt", "onMenuLooking")
  m.menu.ObserveField("closed", "closeMenu")
  m.global.AddField("barSeen", "node", false)
  m.global.barSeen = CreateObject("roSGNode", "Node") ' how far each progress bar was: items/tile.brs
  m.toast = m.top.FindNode("toast")
  m.toastAnim = m.top.FindNode("toastAnim")
  m.toastAnim.ObserveField("state", "onToastMoved")
  m.top.FindNode("toastText").font = fnt("semibold", 30)
  m.top.FindNode("toastSub").font = fnt("regular", 24)
  m.toastTimer = m.top.FindNode("toastTimer")
  m.toastTimer.ObserveField("fire", "hideToast")
  m.global.ObserveField("toast", "onToast")
  ' Music: screens send { queue, index } (or { stop: true }) in musicCmd; nowPlaying says what's on
  m.global.AddField("musicCmd", "assocarray", true)
  m.global.AddField("nowPlaying", "assocarray", false)
  m.global.nowPlaying = {}
  m.global.ObserveField("musicCmd", "onMusicCmd")
  m.audio = m.top.FindNode("audio")
  m.audio.ObserveField("state", "onAudioState")
  m.queue = []
  m.qi = 0
  initBook()
  ' The now-playing card stays up while something's on. Only over a full-screen photo it tucks itself away.
  m.np = m.top.FindNode("np")
  m.np.ObserveField("focusedChild", "onNpFocus")
  m.npLit = false
  m.npHide = m.top.FindNode("npHide")
  m.npHide.ObserveField("fire", "onNpHide")
  m.top.FindNode("npTitle").font = fnt("semibold", 26)
  m.top.FindNode("npSub").font = fnt("regular", 22)
  ' A deep link (from Roku search or the home screen) waits until Home is up
  m.pending = linkFrom(m.global.launchArgs)
  m.top.ObserveField("deepLink", "onDeepLink")
  ' The startup logo stays up until the first screen is ready (Home: once its rows have come in)
  m.splash = m.top.FindNode("splash")
  m.splash.ObserveField("drawn", "onSplashDrawn")
  m.splash.ObserveField("gone", "onSplashGone")
  m.global.ObserveField("launched", "onLaunched")
  m.splash.skipDrawing = m.pending <> invalid
  m.splash.CallFunc("begin")
  m.splash.SetFocus(true)
  m.top.FindNode("grid").uri = "pkg:/images/bg_fhd.jpg"
  m.top.FindNode("glow").uri = "pkg:/images/glow.png"
  start()
end sub

' Dark pop-ups and keyboards everywhere, in the app's colors (the focus in the chosen theme)
sub setPalette()
  pal = CreateObject("roSGNode", "RSGPalette")
  if pal = invalid then return
  a = accent().hex + "FF"
  pal.colors = {
    DialogBackgroundColor: "0x111318FF", DialogItemColor: "0xC8D6E5FF", DialogTextColor: "0xE6EDF5FF",
    DialogFocusColor: a, DialogFocusItemColor: "0x0A0C10FF", DialogSecondaryTextColor: "0x8798ADFF",
    DialogSecondaryItemColor: "0x1F2733FF", DialogInputFieldColor: "0x161A21FF", DialogKeyboardColor: "0x161A21FF", DialogFootprintColor: "0x1F2733FF",
    KeyboardColor: "0x161A21FF", InputFieldColor: "0x161A21FF", FocusColor: a, FocusItemColor: "0x0A0C10FF",
    PrimaryTextColor: "0xE6EDF5FF", SecondaryTextColor: "0x8798ADFF"
  }
  m.top.palette = pal
  m.top.FindNode("glow").blendColor = accent().hex + "FF"
end sub

' The person's colour theme (from SignalBox, so it matches the web app). Screens already up are drawn again.
sub useTheme(t as dynamic)
  if t = invalid or t = "" or t = m.global.theme then return
  m.global.theme = t
  writeReg("theme", t)
  setPalette()
end sub

function flag(b as boolean) as string
  if b then return "1"
  return "0"
end function

function readReg(key as string) as string
  if m.reg.Exists(key) then return m.reg.Read(key)
  return ""
end function

sub writeReg(key as string, value as string)
  m.reg.Write(key, value)
  m.reg.Flush()
end sub

' Where to begin: the address first, then linking, then (on a shared TV) who's watching
sub start()
  m.ahead = invalid
  dropAhead()
  if m.global.token = "" and drawing() then
    m.startLater = true
    return
  end if
  m.homeShown = false
  clearStack()
  if m.global.server = "" then
    push("SetupScreen", {})
  else if m.global.token = "" then
    push("PairScreen", {})
  else
    apiCall("me", "GET", "/api/tv/me")
  end if
end sub

sub handleApi(id as string, r as object)
  if Left(id, 6) = "ahead:" then
    onAhead(id, r)
    return
  end if
  if Left(id, 9) = "booknext:" then
    onBookNext(id, r)
    return
  end if
  if id = "who" then
    ' The profile just picked on a shared TV: their colour, and their first-run questions if they haven't had them
    if r.ok then
      m.global.canMusic = r.data.music = true
      m.global.canBooks = r.data.books = true
      m.global.canPhotos = r.data.photos = true
      m.global.immich = orEmpty(r.data.immich)
      m.global.canReleases = r.data.releases = true
      m.global.releasesWhy = releasesWhy(r.data)
      useTheme(r.data.theme)
      if welcomeOrHome(r.data) then return
    else
      m.global.immich = ""
      m.global.avatar = ""
      m.global.avatarBg = ""
    end if
    showHome()
    return
  end if
  if id <> "me" then return
  if drawing() then
    m.meLater = r
    return
  end if
  if r.status = 401 then
    ' The TV was removed in SignalBox: link it again
    m.global.token = ""
    writeReg("token", "")
    push("PairScreen", {})
  else if not r.ok then
    push("ErrorScreen", { message: errorText(r), retry: true })
  else
    m.global.shared = r.data.tv.shared
    m.global.canDownloads = r.data.downloads = true
    m.global.canReleases = r.data.releases = true
    m.global.serverVersion = orEmpty(r.data.version)
    m.global.releasesWhy = releasesWhy(r.data)
    m.global.canMusic = r.data.music = true
    m.global.canBooks = r.data.books = true
    m.global.canPhotos = r.data.photos = true
    m.global.immich = orEmpty(r.data.immich)
    sayHello()
    useTheme(r.data.theme)
    writeReg("shared", flag(m.global.shared))
    if m.global.shared then
      m.global.profileId = ""
      ' addPin is there from server 0.135.0 on, which can add and move profiles
      push("ProfileScreen", { profiles: r.data.profiles, manage: r.data.addPin <> invalid, addPin: r.data.addPin = true })
    else
      m.global.profileId = ""
      m.global.profileName = r.data.user.name
      if not welcomeOrHome(r.data) then showHome()
    end if
  end if
end sub

' Why an admin doesn't get Find releases ("" when they do, or for members)
function releasesWhy(d as object) as string
  if d.releases = true or d.user = invalid or d.user.role <> "admin" then return ""
  if d.releasesWhy <> invalid then return d.releasesWhy
  ' A server from before Find releases on the TV says nothing about it
  return "Find releases on the TV needs SignalBox 0.52 or newer on the server. Yours runs " + orEmpty(d.version) + "."
end function

sub push(name as string, args as object)
  node = CreateObject("roSGNode", name)
  if node = invalid then return
  launchBeacons(name)
  node.args = args
  paintAccent(node)
  node.ObserveField("nav", "onNav")
  if node.HasField("fanart") then node.ObserveField("fanart", "paintMenu")
  if node.HasField("asking") then node.ObserveField("asking", "paintMenu")
  if m.stack.Count() > 0 then m.stack.Peek().visible = false
  followTheme(node)
  m.screens.AppendChild(node)
  m.stack.Push(node)
  paintMenu()
  fadeIn(node)
  node.takeFocus = true
  if m.splash <> invalid then
    m.splash.SetFocus(true) ' the buttons wait until there's something to see
    if name <> "HomeScreen" then m.splash.ready = true
  end if
end sub

' The startup logo is still drawing itself. Building a screen would make it stutter, so that waits until the wave rolls.
function drawing() as boolean
  return m.splash <> invalid and not m.splash.drawn
end function

sub onSplashDrawn()
  if m.startLater = true then
    m.startLater = false
    start()
  else if m.meLater <> invalid then
    r = m.meLater
    m.meLater = invalid
    handleApi("me", r)
  end if
end sub

sub onLaunched()
  if m.splash <> invalid then m.splash.ready = true
end sub

' The logo has faded away: the first screen takes the remote
sub onSplashGone()
  if m.splash = invalid then return
  m.top.RemoveChild(m.splash)
  m.splash = invalid
  m.global.splash = false
  if m.stack.Count() > 0 then m.stack.Peek().takeFocus = true
  if m.global.launched = true then m.top.signalBeacon("AppLaunchComplete")
end sub

' A new screen fades in quickly instead of snapping on
sub fadeIn(node as object)
  if m.screenFade = invalid then
    m.screenFade = m.top.CreateChild("Animation")
    m.screenFade.duration = 0.2
    m.screenFade.easeFunction = "outQuad"
    m.screenFadeIn = m.screenFade.CreateChild("FloatFieldInterpolator")
    m.screenFadeIn.key = [0.0, 1.0]
    m.screenFadeIn.keyValue = [0.0, 1.0]
    m.screenCount = 0
  end if
  m.screenCount = m.screenCount + 1
  node.id = "screen" + m.screenCount.ToStr()
  m.screenFade.control = "stop"
  node.opacity = 0
  m.screenFadeIn.fieldToInterp = node.id + ".opacity"
  m.screenFade.control = "start"
end sub

sub pop()
  if m.stack.Count() <= 1 then return
  node = m.stack.Pop()
  node.leaving = true
  m.screens.RemoveChild(node)
  top = m.stack.Peek()
  followTheme(top)
  top.visible = true
  paintMenu()
  fadeIn(top)
  top.resumed = true
  top.takeFocus = true
end sub

sub clearStack()
  followTheme(invalid)
  while m.stack.Count() > 0
    n = m.stack.Pop()
    n.leaving = true
    m.screens.RemoveChild(n)
  end while
  paintMenu()
end sub

' ---------- The menu down the left side ----------

' The menu's name for the page a screen shows, or "" for a page without the menu (a movie, an album, the player).
' An album or a person in Photos uses the same screen as Photos itself, and a category the same as the Library.
function sectionOf(node as object) as string
  s = { HomeScreen: "home", SearchScreen: "search", MyListScreen: "list", LibraryScreen: "library", MusicScreen: "music", BooksScreen: "books", PhotosScreen: "photos", DownloadsScreen: "downloads", SettingsScreen: "settings" }[node.subtype()]
  if s = invalid then return ""
  if s = "library" and node.args.cat <> invalid then return "" ' one category
  if s = "photos" and (node.args.album <> invalid or node.args.feed <> invalid) then return ""
  return s
end function

sub paintMenu()
  placeNp()
  s = ""
  if m.stack.Count() > 0 then s = sectionOf(m.stack.Peek())
  if s = "" then
    m.menu.visible = false
    return
  end if
  node = m.stack.Peek()
  m.menu.section = s
  art = ""
  if node.HasField("fanart") then art = node.fanart
  m.menu.fanart = art
  ' A pop-up darkens the page behind it, and the menu with it
  if node.HasField("asking") and node.asking then m.menu.opacity = 0.2 else m.menu.opacity = 1
  m.menu.visible = true
end sub

sub openMenu()
  if not m.menu.visible or m.menu.HasFocus() then return
  m.menu.SetFocus(true)
end sub

' Back to the page, where they were
sub closeMenu()
  m.global.menuOpen = false
  if m.stack.Count() > 0 then m.stack.Peek().takeFocus = true
end sub

' Home stays underneath; the other pages take each other's place, so Back always goes to Home
sub onMenuPicked()
  id = m.menu.picked
  if m.stack.Count() = 0 then return
  if id = sectionOf(m.stack.Peek()) then
    closeMenu()
    return
  end if
  m.global.menuOpen = false
  if id = "home" then
    pop()
    return
  end if
  if id = "profiles" then
    toProfiles()
    return
  end if
  name = { search: "SearchScreen", list: "MyListScreen", library: "LibraryScreen", music: "MusicScreen", books: "BooksScreen", photos: "PhotosScreen", downloads: "DownloadsScreen", settings: "SettingsScreen" }[id]
  if name = invalid then return
  args = {}
  if id = "photos" and aheadFresh() and m.ahead.data <> invalid then args.first = { feed: m.ahead.feed, data: m.ahead.data }
  if m.stack.Count() > 1 then
    old = m.stack.Pop()
    old.leaving = true
    m.screens.RemoveChild(old)
  end if
  push(name, args)
end sub

' Photos is lit in the menu: ask for the first of them now, and load their pictures. A Roku fetches pictures
' nearly one at a time, so this is the head start that has them there when the page opens.
sub onMenuLooking()
  if m.menu.lookingAt <> "photos" or aheadFresh() or sectionOf(m.stack.Peek()) = "photos" then return
  feed = photosFeed()
  if m.aheadCount = invalid then m.aheadCount = 0
  m.aheadCount = m.aheadCount + 1
  m.ahead = { id: "ahead:" + m.aheadCount.ToStr(), feed: feed, at: nowSeconds(), who: m.global.profileId, data: invalid }
  apiCall(m.ahead.id, "GET", feed + "limit=42&offset=0")
end sub

function nowSeconds() as integer
  return CreateObject("roDateTime").AsSeconds()
end function

function aheadFresh() as boolean
  return m.ahead <> invalid and m.ahead.who = m.global.profileId and m.ahead.feed = photosFeed() and nowSeconds() - m.ahead.at < 60
end function

sub onAhead(id as string, r as object)
  if not aheadFresh() or m.ahead.id <> id then return ' someone else is watching now
  if not r.ok then
    m.ahead = invalid
    return
  end if
  m.ahead.data = r.data
  box_ = m.top.FindNode("ahead")
  n = r.data.items.Count()
  if n > 21 then n = 21
  dropAhead()
  ' Backwards, because a Roku starts with the picture it was asked for last
  for i = n - 1 to 0 step -1
    p = box_.CreateChild("Poster")
    aheadPoster(p)
    p.uri = mediaUrl(r.data.items[i].thumb)
  end for
end sub

sub dropAhead()
  box_ = m.top.FindNode("ahead")
  box_.RemoveChildrenIndex(box_.GetChildCount(), 0)
end sub

' The next person mustn't carry on in this one's book
sub toProfiles()
  if m.book <> invalid then stopBook(true)
  m.global.profileId = ""
  start()
end sub

' Screens ask to move with their "nav" field: { dest, args, replace }
sub onNav(event as object)
  n = event.GetData()
  if n = invalid or n.dest = invalid then return
  args = n.args
  if args = invalid then args = {}
  if n.dest = "back" then
    pop()
  else if n.dest = "start" then
    start()
  else if n.dest = "linked" then
    writeReg("server", m.global.server)
    writeReg("lastServer", m.global.server)
    writeReg("token", m.global.token)
    writeReg("mediaKey", m.global.mediaKey)
    writeReg("shared", flag(m.global.shared))
    start()
  else if n.dest = "unlink" then
    stopMusic()
    m.global.token = ""
    m.global.mediaKey = ""
    writeReg("token", "")
    writeReg("mediaKey", "")
    start()
  else if n.dest = "changeServer" then
    stopMusic()
    m.global.server = ""
    m.global.token = ""
    writeReg("server", "")
    writeReg("token", "")
    start()
  else if n.dest = "profiles" then
    toProfiles()
  else if n.dest = "menu" then
    openMenu()
  else if n.dest = "home" then
    showHome()
  else if n.dest = "picked" then
    apiCall("who", "GET", "/api/tv/me")
  else if n.dest = "useTheme" then
    useTheme(args.theme)
  else if n.dest = "renamed" then
    ' Their name is on Home and in the menu: draw those again and come back to Settings
    showHome()
    push("SettingsScreen", {})
  else if n.dest = "theme" then
    ' Picked in Settings: saved on SignalBox by the screen; draw everything again and come back to Settings
    useTheme(args.theme)
    showHome()
    push("SettingsScreen", {})
  else
    if n.replace = true and m.stack.Count() > 1 then
      old = m.stack.Pop()
      old.leaving = true
      m.screens.RemoveChild(old)
    end if
    push(n.dest, args)
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  ' Play/Pause, >> and << run the music or the book when nothing on screen wanted them
  if m.book <> invalid and (key = "play" or key = "fastforward" or key = "rewind") then
    bookKey(key)
    return true
  end if
  if m.queue.Count() > 0 and (key = "play" or key = "fastforward" or key = "rewind") then
    musicKey(key)
    return true
  end if
  ' On the now-playing card: OK opens it; Left, Down or Back go back to the page
  if m.np.HasFocus() then
    if key = "OK" then openNp()
    if key = "left" or key = "down" or key = "back" then closeMenu()
    return true
  end if
  ' Up or Right from the edge of a page: to the card
  if (key = "up" or key = "right") and canReachNp() then
    m.np.SetFocus(true)
    return true
  end if
  ' Left from the edge of a page that has the menu, or the * button, opens it
  if (key = "left" or key = "options") and m.menu.visible then
    openMenu()
    return true
  end if
  if key = "back" and m.stack.Count() > 1 then
    pop()
    return true
  end if
  return false
end function

sub onToast()
  t = m.global.toast
  if t = invalid or t.text = invalid then return
  m.top.FindNode("toastText").text = t.text
  m.top.FindNode("toastSub").text = t.sub
  ' An alert (something needs the admin) is amber or red with a bell and stays up longer; anything else is the green tick
  ring = m.top.FindNode("toastRing")
  ic = m.top.FindNode("toastIcon")
  if t.alert = "bad" or t.alert = "warn" then
    col = &hFFC230FF
    if t.alert = "bad" then col = &hFF5470FF
    ring.blendColor = col - &h55
    ic.blendColor = col
    ic.uri = "pkg:/images/nav_bell.png"
    m.toastTimer.duration = 9
    toastSize(880)
  else
    ring.blendColor = &h00FF9DAA
    ic.blendColor = &h00FF9DFF
    ic.uri = "pkg:/images/nav_check.png"
    m.toastTimer.duration = 5
    toastSize(580)
  end if
  if not m.toast.visible or m.toastGoes = true then
    m.toastGoes = false
    m.toastAnim.control = "stop"
    m.top.FindNode("toastFade").keyValue = [0.0, 1.0]
    m.top.FindNode("toastRise").keyValue = [[0, 26], [0, 0]]
    m.toastAnim.control = "start"
  end if
  m.toast.visible = true
  m.toastTimer.control = "stop"
  m.toastTimer.control = "start"
end sub

' Alerts get a wider toast, so a disk path or a service name fits; it stays anchored to the right edge
sub toastSize(w as integer)
  m.toast.translation = [1870 - w, 930]
  m.top.FindNode("toastBox").width = w
  m.top.FindNode("toastRing").width = w
  m.top.FindNode("toastText").width = w - 110
  m.top.FindNode("toastSub").width = w - 110
end sub

sub hideToast()
  m.toastGoes = true
  m.top.FindNode("toastFade").keyValue = [1.0, 0.0]
  m.top.FindNode("toastRise").keyValue = [[0, 0], [0, 20]]
  m.toastAnim.control = "start"
end sub

sub onToastMoved()
  if m.toastAnim.state <> "stopped" or m.toastGoes <> true then return
  m.toastGoes = false
  m.toast.visible = false
end sub

' The first time someone uses the app it asks their picture, colour and how they like subtitles.
' Not when the app was opened to play something (a deep link): that goes straight through.
function welcomeOrHome(me as object) as boolean
  av = ""
  if me.user <> invalid and me.user.avatar <> invalid then av = me.user.avatar
  m.global.avatar = av
  m.global.canRename = false
  if me.user <> invalid and me.user.rename = true then m.global.canRename = true
  m.global.avatarBg = ""
  if me.user <> invalid then
    m.global.userColor = hexColor(me.user.color)
    if me.user.avatarBg <> invalid then m.global.avatarBg = me.user.avatarBg
  end if
  if (me.welcome <> true and me.pickavatar <> true and me.pickAvatar <> true) or m.pending <> invalid then return false
  clearStack()
  push("WelcomeScreen", { welcome: me.welcome = true, pic: me.pickAvatar = true, avatar: av, avatarBg: m.global.avatarBg, color: m.global.userColor })
  return true
end function

' Home, plus whatever a waiting deep link asked for on top of it
sub showHome()
  clearStack()
  m.menu.rebuild = true
  push("HomeScreen", {})
  m.homeShown = true
  if m.pending <> invalid then
    link = m.pending
    m.pending = invalid
    m.global.launchToPlayer = (link.screen = "PlayerScreen")
    openLink(link)
  end if
end sub

' Roku times how long the app takes to start. Setting up, linking, choosing a profile
' or an error before the first Home count as a "dialog" and are left out of that time;
' Home sends AppLaunchComplete once its rows are on screen.
sub launchBeacons(name as string)
  if m.homeEver = true then return
  if name = "HomeScreen" then
    m.homeEver = true
    if m.dialogOpen = true then m.top.signalBeacon("AppDialogComplete")
    m.dialogOpen = false
  else if (name = "SetupScreen" or name = "PairScreen") and m.global.launched <> true and m.global.launchToPlayer <> true then
    ' Signed out: the server and sign-in screen is this app's home page until someone signs in,
    ' so the launch is complete as soon as it's up (when the startup logo goes, if it's still there).
    ' Finding the server and signing in come after the launch, not inside it.
    m.homeEver = true
    if m.dialogOpen = true then m.top.signalBeacon("AppDialogComplete")
    m.dialogOpen = false
    m.global.launched = true
    if m.global.splash <> true then m.top.signalBeacon("AppLaunchComplete")
  else if m.dialogOpen <> true then
    ' Before Home on a signed-in TV: "Who's watching?", the first-time questions or a start-up error
    m.dialogOpen = true
    m.top.signalBeacon("AppDialogInitiate")
  end if
end sub

' Deep links carry contentId and mediaType. contentId is the SignalBox library id,
' optionally written as "movie:12" or "episode:301".
function linkFrom(a as dynamic) as dynamic
  if a = invalid or type(a) <> "roAssociativeArray" then return invalid
  if a.contentId = invalid or a.mediaType = invalid then return invalid
  id = a.contentId.ToStr().Trim()
  kind = LCase(a.mediaType.ToStr().Trim())
  colon = Instr(1, id, ":")
  if colon > 0 then id = Mid(id, colon + 1)
  if id = "" then return invalid
  if kind = "movie" or kind = "shortformvideo" or kind = "tvspecial" then return { screen: "PlayerScreen", kind: "movie", id: id }
  if kind = "episode" then return { screen: "PlayerScreen", kind: "episode", id: id }
  if kind = "series" or kind = "season" then return { screen: "DetailsScreen", kind: "show", id: id }
  return invalid
end function

sub onDeepLink()
  link = linkFrom(m.top.deepLink)
  if link = invalid then return
  if m.homeShown then
    clearStack()
    push("HomeScreen", {})
    openLink(link)
  else
    m.pending = link
  end if
end sub

' Movies and episodes play straight away from where this person left off
sub openLink(link as object)
  if link.screen = "PlayerScreen" then
    push("PlayerScreen", { kind: link.kind, id: link.id, from: -1 })
  else
    push("DetailsScreen", { kind: link.kind, id: link.id })
  end if
end sub

' Tell SignalBox where this TV is on the network and which channel it is, so "Play on TV" on a phone
' can open something here (through the Roku's own External Control Protocol on port 8060)
sub sayHello()
  ip = ""
  addrs = CreateObject("roDeviceInfo").GetIPAddrs()
  if addrs <> invalid then
    for each k in addrs
      if ip = "" then ip = addrs[k]
    end for
  end if
  if ip = "" then return
  apiCall("hello", "POST", "/api/tv/hello", { ip: ip, channel: CreateObject("roAppInfo").GetID() })
end sub

' ---------- Music ----------

sub onMusicCmd()
  c = m.global.musicCmd
  if c = invalid then return
  if c.theme <> invalid then
    playTheme(c.theme, c.show)
  else if c.stop = true then
    stopMusic()
  else if c.book <> invalid then
    playBook(c.book, c.at)
  else if c.bookKey <> invalid then
    if m.book <> invalid then bookKey(c.bookKey)
  else if c.queue <> invalid and c.queue.Count() > 0 then
    if m.book <> invalid then stopBook(true)
    m.queue = c.queue
    i = 0
    if c.index <> invalid then i = c.index
    playSong(i)
  end if
end sub

sub playSong(i as integer)
  if i < 0 or i >= m.queue.Count() then return
  m.themeShow = invalid
  m.qi = i
  s = m.queue[i]
  cn = CreateObject("roSGNode", "ContentNode")
  cn.url = s.url
  cn.title = s.title
  cn.streamFormat = s.format
  m.audio.control = "stop"
  m.audio.content = cn
  m.audio.control = "play"
  apiCall("played", "POST", "/api/tv/music/played/" + s.id, { done: false })
  paintNp("Playing")
end sub

sub stopMusic()
  if m.book <> invalid then stopBook(true)
  m.themeShow = invalid
  m.audio.control = "stop"
  m.queue = []
  m.global.nowPlaying = {}
  placeNp()
end sub

sub paintNp(how as string)
  if m.queue.Count() = 0 then return
  s = m.queue[m.qi]
  m.top.FindNode("npArt").uri = s.cover
  m.top.FindNode("npTitle").text = s.title
  m.top.FindNode("npSub").text = how + " · " + s.artist
  m.global.nowPlaying = { id: s.id, album: s.album, paused: how = "Paused" }
  showNp()
end sub

' ---------- A show's theme ----------

' Quietly, once, when a show's page opens. A Roku plays one sound at a time, so it uses the same player as the
' music, and never starts while there's a song or a book (not even a paused one).
sub playTheme(url as string, show as string)
  if m.queue.Count() > 0 or m.book <> invalid or m.stack.Count() = 0 then return
  if m.themeShow = show then return
  if not inShow(m.stack.Peek(), show) then return ' they've gone on already
  cn = CreateObject("roSGNode", "ContentNode")
  cn.url = mediaUrl(url)
  cn.streamFormat = "mp3"
  m.audio.control = "stop"
  m.audio.content = cn
  m.audio.control = "play"
  m.themeShow = show
end sub

' Another page came up (invalid: none): the theme goes on in the show's own seasons and episodes, and stops anywhere else
sub followTheme(node as object)
  if m.themeShow = invalid then return
  if node <> invalid and inShow(node, m.themeShow) then return
  m.themeShow = invalid
  m.audio.control = "stop"
end sub

function inShow(node as object, show as string) as boolean
  page = node.subtype()
  if page = "SeasonScreen" then return idText(node.args.showId) = show
  if page <> "DetailsScreen" then return false
  return node.args.kind = "episode" or (node.args.kind = "show" and idText(node.args.id) = show)
end function

' ---------- The now-playing card ----------

' Something changed: over a full-screen photo, that shows the card for a moment
sub showNp()
  m.npHide.control = "stop"
  m.npHide.control = "start"
  placeNp()
end sub

sub onNpHide()
  m.npHide.control = "stop"
  placeNp()
end sub

' Whether the card belongs on the page that's open
sub placeNp()
  on = false
  if m.stack.Count() > 0 and (m.book <> invalid or m.queue.Count() > 0) then
    node = m.stack.Peek()
    page = node.subtype()
    if page = "PhotoViewerScreen" then
      on = m.npHide.control = "start"
    else if page = "BookScreen" and m.book <> invalid then
      on = node.args.id <> m.book.id ' its own page shows all of this already
    else
      on = { PlayerScreen: true, ProfileScreen: true, WelcomeScreen: true, SetupScreen: true, PairScreen: true, ErrorScreen: true }[page] = invalid
    end if
    ' A pop-up darkens the page behind it, and the card with it
    if node.HasField("asking") and node.asking then m.np.opacity = 0.2 else m.np.opacity = 1
  end if
  if not on and m.np.HasFocus() then closeMenu()
  m.np.visible = on
  ' Pages with words in that corner make room (roomForCard)
  if m.global.npUp <> on then m.global.npUp = on
end sub

function canReachNp() as boolean
  return m.np.visible and m.np.opacity = 1 and m.stack.Peek().subtype() <> "PhotoViewerScreen"
end function

' The card counts as the menu while it has the remote: pages don't take the focus for something that just loaded, and
' nothing on them is lit
sub onNpFocus()
  on = m.np.HasFocus()
  if on = m.npLit then return
  m.npLit = on
  m.global.menuOpen = on
  if on then
    m.top.FindNode("npBox").uri = accentImg("btn_focus")
    m.top.FindNode("npTitle").color = theme().bg
    m.top.FindNode("npSub").color = theme().bg
  else
    m.top.FindNode("npBox").uri = "pkg:/images/panel.9.png"
    m.top.FindNode("npTitle").color = "0xE6EDF5FF"
    m.top.FindNode("npSub").color = "0x8798ADFF"
  end if
end sub

' The book's page, or the album the song is from
sub openNp()
  name = "BookScreen"
  id = ""
  if m.book <> invalid then
    id = m.book.id
  else if m.queue.Count() > 0 then
    name = "AlbumScreen"
    id = orEmpty(m.queue[m.qi].album)
  end if
  top = m.stack.Peek()
  if id = "" or (top.subtype() = name and top.args.id = id) then
    closeMenu() ' already there
    return
  end if
  m.screens.SetFocus(true) ' off the card first; the new page takes it from here
  push(name, { id: id })
end sub

sub onAudioState()
  st = m.audio.state
  if m.book <> invalid then
    onBookState(st)
    return
  end if
  if m.queue.Count() = 0 then return
  if st = "finished" or st = "error" then
    if m.qi < m.queue.Count() - 1 then
      playSong(m.qi + 1)
    else
      stopMusic()
    end if
  else if st = "paused" then
    paintNp("Paused")
  else if st = "playing" then
    paintNp("Playing")
  end if
end sub

sub musicKey(key as string)
  paintNp("Playing")
  if key = "play" then
    if m.audio.state = "playing" then m.audio.control = "pause" else m.audio.control = "resume"
  else if key = "fastforward" then
    if m.qi < m.queue.Count() - 1 then playSong(m.qi + 1)
  else if key = "rewind" then
    if m.audio.position > 4 or m.qi = 0 then
      m.audio.seek = 0
    else
      playSong(m.qi - 1)
    end if
  end if
end sub
