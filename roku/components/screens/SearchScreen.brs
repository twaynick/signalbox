sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("hint").font = fnt("regular", 28)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("tip").font = fnt("regular", 22)
  m.keyboard = m.top.FindNode("keyboard")
  m.keyboard.ObserveField("text", "onText")
  ' Dark keys to match the rest of the app (the stock keyboard is bright blue)
  t = theme()
  m.keyboard.keyColor = t.text
  m.keyboard.focusedKeyColor = t.bg
  m.keyboard.focusBitmapUri = accentImg("btn_focus")
  ' No picture behind the keys: a 9-patch there was drawn at its own small size, a stray box in the middle
  m.keyboard.keyboardBitmapUri = "pkg:/images/clear.png"
  if m.keyboard.HasField("showTextEditBox") then m.keyboard.showTextEditBox = false
  box_ = m.keyboard.textEditBox
  if box_ <> invalid then box_.visible = false
  m.fieldText = m.top.FindNode("fieldText")
  m.fieldText.font = fnt("semibold", 36)
  showField()
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("itemSelected", "onSelect")
  m.wait = m.top.FindNode("wait")
  m.wait.ObserveField("fire", "search")
end sub

sub onTakeFocus()
  if m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 and m.inGrid = true then
    m.grid.SetFocus(true)
  else
    m.keyboard.SetFocus(true)
  end if
end sub
sub onResumed()
end sub
sub onLeaving()
  m.wait.control = "stop"
end sub

sub showField()
  t = theme()
  if m.keyboard.text = "" then
    if m.global.canMusic = true then
      m.fieldText.text = "Movie, show or music"
    else
      m.fieldText.text = "Movie or show"
    end if
    m.fieldText.color = t.muted
  else
    m.fieldText.text = m.keyboard.text + "_"
    m.fieldText.color = t.white
  end if
end sub

sub onText()
  showField()
  m.wait.control = "stop"
  m.wait.control = "start"
end sub

sub search()
  term = m.keyboard.text.Trim()
  if Len(term) < 2 then
    m.grid.content = invalid
    m.top.FindNode("status").text = ""
    m.top.FindNode("hint").visible = true
    return
  end if
  m.top.FindNode("hint").visible = false
  m.top.FindNode("status").text = "Searching…"
  m.term = term
  apiCall("search", "GET", "/api/tv/search?term=" + term.EncodeUriComponent())
end sub

sub handleApi(id as string, r as object)
  status = m.top.FindNode("status")
  if id = "trailer" then
    if not r.ok then
      showToast("Couldn't get the trailer", errorText(r))
    else if orEmpty(r.data.youtube) = "" then
      showToast("No trailer yet", orEmpty(r.data.why))
    else
      showTrailer(r.data.youtube)
    end if
    return
  end if
  if id = "search" then
    if not r.ok then
      status.text = errorText(r)
      return
    end if
    root = CreateObject("roSGNode", "ContentNode")
    for each x in r.data.results
      have = x.libraryId <> invalid and (x.type = "show" or x.hasFile = true)
      sub_ = "Movie"
      if x.type = "show" then sub_ = "Show"
      if x.year <> invalid then sub_ = x.year.ToStr() + " · " + sub_
      badge = ""
      badgeColor = theme().green
      if have then badge = "Watch"
      if not have and x.libraryId <> invalid then
        badge = "Tracked"
        badgeColor = theme().amber
      end if
      lib = ""
      if x.libraryId <> invalid then lib = x.libraryId.ToStr()
      tmdb = ""
      if x.tmdbId <> invalid then tmdb = x.tmdbId.ToStr()
      item(root, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, mkind: x.type, ext: x.extId.ToStr(), lib: lib, have: have, badge: badge, badgeColor: badgeColor, pct: 0, square: false, trailer: orEmpty(x.trailer), tmdb: tmdb })
    end for
    ' Music after the titles: albums (and the albums of an artist that matches) open the album
    if r.data.music <> invalid and r.data.music.albums <> invalid then
      for each a in r.data.music.albums
        sub_ = orEmpty(a.artist)
        if a.year <> invalid and a.year > 0 then sub_ = sub_ + " · " + a.year.ToStr()
        item(root, { title: a.title, HDPosterUrl: mediaUrl(a.cover), ShortDescriptionLine1: sub_, mkind: "album", ext: "", lib: a.id, have: true, badge: "Album", badgeColor: theme().violet, pct: 0, square: true })
      end for
    end if
    m.grid.content = root
    if root.GetChildCount() = 0 then
      status.text = "Nothing found for " + Chr(34) + m.term + Chr(34) + "."
    else
      status.text = ""
    end if
  else if id = "pick" then
    if not r.ok then
      showToast("Couldn't add it", errorText(r))
      return
    end if
    ' It's in the library now: search again later shows it as Tracked
    m.pick.lib = r.data.id.ToStr()
    go("ReleasesScreen", { kind: r.data.kind, id: r.data.id.ToStr() })
  else if id = "add" then
    if not r.ok then
      showToast("Couldn't add it", errorText(r))
      return
    end if
    req = r.data.request
    if r.data.already = true then
      showToast(req.title + " is already on your list", "")
    else if req.status = "pending" then
      showToast("Added " + req.title, "Waiting for the admin's OK. Follow it in My list.")
    else
      showToast("Added " + req.title, "It's on its way. Follow it in My list.")
    end if
  end if
end sub

sub onSelect()
  x = m.grid.content.GetChild(m.grid.itemSelected)
  if x.mkind = "album" then
    go("AlbumScreen", { id: x.lib })
    return
  end if
  ' Anything in the library opens its page: the page reads the library itself, so a file on disk always plays
  ' (Radarr's search can say "no file" for a movie that has one). With nothing on disk, the page says so
  ' and admins get Find releases there.
  if x.have or x.lib <> "" then
    go("DetailsScreen", { kind: x.mkind, id: x.lib })
    return
  end if
  m.pick = x
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.title = x.title
  m.choices = ["add", "cancel"]
  if m.global.canReleases = true and x.lib <> "" then
    ' Already in Radarr/Sonarr but nothing on disk: an admin can pick a release by hand
    d.kicker = "NOT DOWNLOADED YET"
    d.message = "It's in " + appName(x.mkind) + " but nothing has downloaded. Search your indexers and pick a release yourself."
    d.markCurrent = false
    d.stacked = true
    d.current = 0
    d.buttons = ["Find releases", "Watch the trailer", "Cancel"]
    m.choices = ["releases", "trailer", "cancel"]
  else if m.global.canReleases = true then
    d.message = "Add it and let " + appName(x.mkind) + " find it, or add it without searching and pick a release yourself."
    d.markCurrent = false
    d.stacked = true
    d.current = 0
    d.buttons = ["Add to my list", "Add and pick a release", "Watch the trailer", "Cancel"]
    m.choices = ["add", "pick", "trailer", "cancel"]
  else
    d.message = "SignalBox will find it and download it, and you'll see how it's going in My list."
    d.markCurrent = false
    d.stacked = true
    d.current = 0
    d.buttons = ["Add to my list", "Watch the trailer", "Cancel"]
    m.choices = ["add", "trailer", "cancel"]
  end if
  d.ObserveField("buttonSelected", "onDialog")
  d.ObserveField("closed", "onDialogClosed")
  m.dialog = d
  d.SetFocus(true)
end sub

function appName(kind as string) as string
  if kind = "show" then return "Sonarr"
  return "Radarr"
end function

sub onDialog()
  choice = m.choices[m.dialog.buttonSelected]
  closeDialog()
  if choice = "add" then
    apiCall("add", "POST", "/api/tv/list", keepCase(["type", m.pick.mkind, "extId", m.pick.ext.ToInt()]))
  else if choice = "pick" then
    showToast("Adding " + m.pick.title, "Then you can pick a release.")
    apiCall("pick", "POST", "/api/tv/list/pick", keepCase(["type", m.pick.mkind, "extId", m.pick.ext.ToInt()]))
  else if choice = "releases" then
    go("ReleasesScreen", { kind: m.pick.mkind, id: m.pick.lib })
  else if choice = "trailer" then
    if m.pick.trailer <> "" then
      showTrailer(m.pick.trailer)
    else
      q = ""
      if m.pick.tmdb <> "" then q = "?tmdb=" + m.pick.tmdb
      apiCall("trailer", "GET", "/api/tv/trailer/" + m.pick.mkind + "/" + m.pick.ext + q)
    end if
  end if
end sub

' Roku apps can't open YouTube: the server fetches the trailer once, then it plays here
' (or the panel shows a QR code for the phone if YouTube won't give it)
sub showTrailer(video as string)
  m.ytVideo = video
  m.qrBox = m.top.CreateChild("TrailerQr")
  m.qrBox.title = m.pick.title
  m.qrBox.ObserveField("closed", "closeTrailer")
  m.qrBox.ObserveField("ready", "onTrailerReady")
  m.qrBox.video = video
  m.qrBox.SetFocus(true)
end sub

sub onTrailerReady()
  closeTrailer()
  go("PlayerScreen", { kind: "yt", id: m.ytVideo, from: 0 })
end sub

sub closeTrailer()
  if m.qrBox = invalid then return
  m.top.RemoveChild(m.qrBox)
  m.qrBox = invalid
  m.grid.SetFocus(true)
end sub

sub onDialogClosed()
  closeDialog()
end sub

sub closeDialog()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  m.grid.SetFocus(true)
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "right" and m.keyboard.IsInFocusChain() and m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 then
    m.inGrid = true
    m.grid.SetFocus(true)
    return true
  end if
  if key = "left" and m.grid.HasFocus() then
    m.inGrid = false
    m.keyboard.SetFocus(true)
    return true
  end if
  return false
end function
