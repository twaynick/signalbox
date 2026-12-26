' Playlists on any screen: the Add to playlist pop-up, and typing a name. A screen that includes this (after api.brs)
' lets listsApi(id, r) look at every answer first, and defines listMade(r) for when a playlist was made or renamed.

' what: the body's names and values, like ["kind", "movie", "id", 12]
sub addToPlaylist(what as object, title as string)
  if waitingFor("plList") then return
  m.plWhat = what
  m.plTitle = title
  q = ""
  for i = 0 to what.Count() - 2 step 2
    if q <> "" then q = q + "&"
    q = q + what[i] + "=" + what[i + 1].ToStr()
  end for
  apiCall("plList", "GET", "/api/tv/playlists?" + q)
end sub

function listsApi(id as string, r as object) as boolean
  if id = "plList" then
    if r.ok then
      showPlaylistPicker(r.data.items)
    else
      showToast("Couldn't get your playlists", errorText(r))
    end if
    return true
  end if
  if id = "plAdd" or id = "plRemove" then
    if not r.ok then
      showToast("Couldn't change that playlist", errorText(r))
      return true
    end if
    n = r.data.added
    head = "Added to "
    if id = "plRemove" then
      n = r.data.removed
      head = "Removed from "
    end if
    note = m.plTitle
    if n > 1 then note = titlesText(n)
    showToast(head + r.data.title, note)
    return true
  end if
  if id = "plName" then
    if not r.ok then
      ' Say what's wrong and let them change the name they typed
      askListName(m.plName.title, m.plName.typed, errorText(r))
      return true
    end if
    if m.plName.path = "/api/tv/playlists" then
      if m.plName.what <> invalid then
        showToast("Added to " + r.data.title, titlesText(r.data.added))
      else
        showToast("Made " + r.data.title)
      end if
    end if
    listMade(r)
    return true
  end if
  return false
end function

function titlesText(n as integer) as string
  if n = 1 then return "1 title"
  return n.ToStr() + " titles"
end function

sub showPlaylistPicker(items as object)
  m.plItems = items
  names = []
  for each p in items
    words = p.title
    if p.has = true then words = "Remove from " + words
    names.Push(words)
  end for
  names.Push("New playlist...")
  openPicker("ADD TO PLAYLIST", m.plTitle, names, "onPlaylistPicked")
end sub

sub onPlaylistPicked()
  i = m.picker.selected
  closePicker()
  if i >= m.plItems.Count() then
    newPlaylist(m.plWhat)
    return
  end if
  p = m.plItems[i]
  if p.has = true then
    apiCall("plRemove", "POST", "/api/tv/playlists/" + p.id.ToStr() + "/remove", keepCase(m.plWhat))
  else
    apiCall("plAdd", "POST", "/api/tv/playlists/" + p.id.ToStr() + "/add", keepCase(m.plWhat))
  end if
end sub

' A list to pick from, on top of the screen. `picked` is the name of the sub to run; it closes the list itself.
sub openPicker(kicker as string, title as string, names as object, picked as string)
  ' One at a time, or the first would stay on the screen for good. And none if they've gone on to something else.
  if m.picker <> invalid or not mayFocus() then return
  p = m.top.CreateChild("SbPicker")
  paintAccent(p)
  p.kicker = kicker
  p.title = title
  p.items = names
  p.ObserveField("selected", picked)
  p.ObserveField("closed", "closePicker")
  m.picker = p
  p.takeFocus = true
end sub

sub closePicker()
  if m.picker = invalid then return
  m.top.RemoveChild(m.picker)
  m.picker = invalid
  m.top.takeFocus = true
end sub

' Makes a playlist, with something in it when `what` is given
sub newPlaylist(what = invalid as dynamic)
  m.plName = { path: "/api/tv/playlists", what: what, title: "New playlist", typed: "" }
  askListName("New playlist", "", "")
end sub

sub renamePlaylist(id as string, name as string)
  m.plName = { path: "/api/tv/playlists/" + id + "/rename", what: invalid, title: "Rename playlist", typed: name }
  askListName("Rename playlist", name, "")
end sub

' Roku's own keyboard, in the app's colours
sub askListName(title as string, text as string, problem as string)
  d = CreateObject("roSGNode", "StandardKeyboardDialog")
  d.title = title
  if problem <> "" then d.message = [problem]
  d.keyboardDomain = "generic"
  d.text = text
  if d.textEditBox <> invalid then
    d.textEditBox.maxTextLength = 60
    d.textEditBox.cursorPosition = Len(text)
  end if
  d.buttons = ["Save", "Cancel"]
  d.ObserveField("buttonSelected", "onListName")
  d.ObserveField("wasClosed", "onListNameClosed")
  m.plDialog = d
  m.top.GetScene().dialog = d
end sub

sub onListName()
  d = m.plDialog
  if d = invalid then return
  choice = d.buttonSelected
  name = d.text.Trim()
  d.close = true
  m.plDialog = invalid
  m.top.takeFocus = true
  if choice <> 0 or name = "" then return
  m.plName.typed = name
  body = ["name", name]
  if m.plName.what <> invalid then body.Append(m.plName.what)
  apiCall("plName", "POST", m.plName.path, keepCase(body))
end sub

sub onListNameClosed()
  if m.plDialog = invalid then return
  m.plDialog = invalid
  m.top.takeFocus = true
end sub

' One tile of a collection: the movie, or one that isn't here yet (with a badge that says so)
function seriesTile(line as object, x as object) as object
  badge = ""
  color = theme().amber
  pct = 0
  if x.hasFile <> true then
    badge = "Not in library"
    if x.libraryId <> invalid then
      badge = "Not on disk"
    else if x.listed = true then
      badge = "On Watchlist"
    end if
  else if x.progress <> invalid then
    if x.progress.done = true then
      badge = "Watched"
      color = theme().green
    else
      pct = x.progress.pct
    end if
  end if
  return item(line, { title: x.title, ShortDescriptionLine1: orEmpty(x.year), HDPosterUrl: mediaUrl(x.poster), ext: orEmpty(x.extId), lib: orEmpty(x.libraryId), badge: badge, badgeColor: color, pct: pct, ready: x.hasFile = true })
end function

sub openSeriesTile(x as object)
  if x.lib <> "" then
    go("DetailsScreen", { kind: "movie", id: x.lib })
  else
    go("TitleScreen", { kind: "movie", ext: x.ext })
  end if
end sub
