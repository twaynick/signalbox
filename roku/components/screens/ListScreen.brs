sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  roomForCard(["title"])
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("meta").font = fnt("regular", 30)
  m.top.FindNode("overview").font = fnt("regular", 28)
  m.top.FindNode("hint").font = fnt("mono", 22)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.buttonBox = m.top.FindNode("buttons")
  m.posters = m.top.FindNode("posters")
  m.lines = m.top.FindNode("lines")
  m.posters.ObserveField("rowItemSelected", "onPoster")
  m.lines.ObserveField("rowItemSelected", "onLine")
  m.btns = []
  m.actions = []
  m.btnIndex = 0
  m.zone = "buttons"
  m.editing = false
  watchLoading(m.top.FindNode("status"))
end sub

function own() as boolean
  return m.top.args.kind = "playlist"
end function

function listPath() as string
  if own() then return "/api/tv/playlists/" + m.top.args.id
  return "/api/tv/collection/" + m.top.args.id
end function

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    load()
  end if
  focusZone(m.zone)
end sub
sub onResumed()
  load() ' what's watched changed
end sub
sub onLeaving()
end sub

sub load()
  apiCall("list", "GET", listPath())
end sub

function rows() as object
  if own() then return m.lines
  return m.posters
end function

sub focusZone(z as string)
  r = rows()
  if z = "rows" and r.content <> invalid and r.content.GetChildCount() > 0 then
    m.zone = "rows"
    r.SetFocus(true)
  else
    m.zone = "buttons"
    m.buttonBox.SetFocus(true) ' a sibling, so the list gives up the arrow keys
  end if
  paintButtons()
end sub

sub paintButtons()
  x = 0
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "buttons" and i = m.btnIndex)
    m.btns[i].translation = [x, 0]
    x = x + m.btns[i].width + 18
  end for
end sub

sub addButton(text as string, icon as string, action as string)
  n = m.buttonBox.CreateChild("SbButton")
  n.compact = true
  n.icon = icon
  n.primary = action = "play"
  n.text = text
  m.btns.Push(n)
  m.actions.Push(action)
end sub

sub setButtons()
  d = m.data
  m.buttonBox.RemoveChildrenIndex(m.buttonBox.GetChildCount(), 0)
  m.btns = []
  m.actions = []
  if d.play <> invalid then
    verb = "Play"
    if d.play.resume = true then verb = "Resume"
    if d.play.again = true then verb = "Watch again"
    if not own() or d.play.resume = true then verb = verb + " " + d.play.label
    addButton(verb, "play", "play")
  end if
  if d.shuffle <> invalid then addButton("Shuffle", "shuffle", "shuffle")
  if own() then
    if d.items.Count() > 0 then
      if m.editing then addButton("Done changing", "checked", "edit") else addButton("Change order or remove", "episodes", "edit")
    end if
    addButton("Rename", "pencil", "rename")
    addButton("Delete playlist", "trash", "delete")
  else
    addButton("Add to playlist", "playlist", "add")
  end if
  if m.btnIndex >= m.btns.Count() then m.btnIndex = 0
  paintButtons()
end sub

sub listMade(_r as object)
  if own() then load()
end sub

sub handleApi(id as string, r as object)
  if listsApi(id, r) then return
  if id = "change" then
    if not r.ok then showToast("Couldn't change the playlist", errorText(r))
    load()
    return
  end if
  if id = "delete" then
    if r.ok then
      showToast("Deleted " + m.data.title)
      go("back")
    else
      showToast("Couldn't delete it", errorText(r))
    end if
    return
  end if
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  d = r.data
  m.data = d
  status.text = ""
  m.top.FindNode("title").text = d.title
  if orEmpty(d.fanart) <> "" then m.top.FindNode("backdrop").uri = mediaUrl(d.fanart)
  meta = []
  if own() then
    m.top.FindNode("kicker").text = "PLAYLIST"
    meta.Push(titlesText(d.items.Count()))
  else
    m.top.FindNode("kicker").text = "COLLECTION"
    words = d.count.ToStr() + " movie"
    if d.count <> 1 then words = words + "s"
    meta.Push(words)
    m.top.FindNode("overview").text = orEmpty(d.overview)
  end if
  if d.minutes > 0 then meta.Push(minutesText(d.minutes * 60))
  if not own() and d.items.Count() > d.count then meta.Push((d.items.Count() - d.count).ToStr() + " you don't have")
  m.top.FindNode("meta").text = meta.Join("  ·  ")
  if d.items.Count() = 0 then m.editing = false
  if own() then
    m.buttonBox.translation = [140, 270]
    m.lines.translation = [140, 400]
    showLines()
  else
    showPosters()
  end if
  setButtons()
  paintHint()
  if own() and d.items.Count() = 0 then status.text = "Nothing in here yet. Open a movie, show or episode and pick Add to playlist."
  if m.top.visible and m.picker = invalid and m.dialog = invalid and m.plDialog = invalid then focusZone(m.zone)
end sub

sub paintHint()
  words = ""
  if own() and m.data.items.Count() > 0 then
    words = "OK PLAYS FROM THERE  ·  * MOVES IT OR TAKES IT OUT"
    if m.editing then words = "PRESS OK ON A TITLE TO MOVE IT OR TAKE IT OUT"
  end if
  m.top.FindNode("hint").text = words
end sub

sub showPosters()
  at = m.posters.rowItemFocused
  root = CreateObject("roSGNode", "ContentNode")
  line = invalid
  for each x in m.data.items
    if line = invalid or line.GetChildCount() >= 7 then line = root.CreateChild("ContentNode")
    seriesTile(line, x)
  end for
  m.posters.content = root
  m.posters.visible = true
  if at <> invalid and at.Count() = 2 and at[0] >= 0 and at[0] < root.GetChildCount() then m.posters.jumpToRowItem = at
end sub

sub showLines()
  at = 0
  f = m.lines.rowItemFocused
  if f <> invalid and f.Count() = 2 and f[0] > 0 then at = f[0]
  root = CreateObject("roSGNode", "ContentNode")
  for i = 0 to m.data.items.Count() - 1
    x = m.data.items[i]
    ' After moving one, stay on it
    if m.keepKey <> invalid and x.key = m.keepKey then at = i
    pct = 0
    done = false
    if x.progress <> invalid then
      pct = x.progress.pct
      done = x.progress.done = true
    end if
    meta = orEmpty(x.sub)
    if x.runtime <> invalid and x.runtime > 0 then meta = meta + "  ·  " + x.runtime.ToStr() + " min"
    line = root.CreateChild("ContentNode")
    item(line, { title: x.title, ShortDescriptionLine1: meta, HDPosterUrl: mediaUrl(x.still), number: (i + 1).ToStr(), pct: pct, done: done, text: "", plain: true })
  end for
  m.keepKey = invalid
  m.lines.content = root
  m.lines.visible = root.GetChildCount() > 0
  if at >= root.GetChildCount() then at = root.GetChildCount() - 1
  if at > 0 then m.lines.jumpToRowItem = [at, 0]
end sub

' Plays from this one on: the player asks for what's next in this list
sub playFrom(kind as string, id as dynamic, from = -1 as integer, seed = "" as string)
  list = "c"
  if own() then list = "p"
  go("PlayerScreen", { kind: kind, id: id.ToStr(), from: from, list: list + m.top.args.id, seed: seed })
end sub

sub onPoster()
  f = m.posters.rowItemSelected
  openSeriesTile(m.posters.content.GetChild(f[0]).GetChild(f[1]))
end sub

sub onLine()
  x = m.data.items[m.lines.rowItemSelected[0]]
  if x = invalid then return
  if m.editing or x.gone = true then
    changeMenu(m.lines.rowItemSelected[0])
  else
    playFrom(x.kind, x.id)
  end if
end sub

' ---------- Changing a playlist ----------

sub changeMenu(i as integer)
  m.changeAt = i
  n = m.data.items.Count()
  m.changes = []
  names = []
  if i > 0 then
    names.Push("Move up")
    m.changes.Push(i - 1)
  end if
  if i < n - 1 then
    names.Push("Move down")
    m.changes.Push(i + 1)
  end if
  if i > 1 then
    names.Push("Move to the top")
    m.changes.Push(0)
  end if
  names.Push("Remove from playlist")
  m.changes.Push(-1)
  if m.data.items[i].gone <> true then
    names.Push("Open its page")
    m.changes.Push(-2)
  end if
  openPicker("CHANGE", m.data.items[i].title, names, "onChangePicked")
end sub

sub onChangePicked()
  dest = m.changes[m.picker.selected]
  x = m.data.items[m.changeAt]
  closePicker()
  if dest = -2 then
    go("DetailsScreen", { kind: x.kind, id: x.id.ToStr() })
  else if dest = -1 then
    apiCall("change", "POST", listPath() + "/remove", { key: x.key })
  else
    keys = []
    for i = 0 to m.data.items.Count() - 1
      if i <> m.changeAt then keys.Push(m.data.items[i].key)
    end for
    out = []
    for i = 0 to keys.Count()
      if i = dest then out.Push(x.key)
      if i < keys.Count() then out.Push(keys[i])
    end for
    m.keepKey = x.key
    apiCall("change", "POST", listPath() + "/order", { keys: out })
  end if
end sub

sub askDelete()
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.kicker = "PLAYLIST"
  d.title = "Delete " + m.data.title + "?"
  d.message = "Only the playlist goes away. The movies and episodes in it stay in the library."
  d.buttons = ["Keep it", "Delete playlist"]
  d.ObserveField("buttonSelected", "onDeletePicked")
  d.ObserveField("closed", "closeDelete")
  m.dialog = d
  d.SetFocus(true)
end sub

sub onDeletePicked()
  sure = m.dialog.buttonSelected = 1
  closeDelete()
  if sure then apiCall("delete", "POST", listPath() + "/delete", {})
end sub

sub closeDelete()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  focusZone("buttons")
end sub

sub runAction(a as string)
  d = m.data
  if a = "play" then
    from = -1
    if d.play.again = true then from = 0
    playFrom(d.play.kind, d.play.id, from)
  else if a = "shuffle" then
    playFrom(d.shuffle.kind, d.shuffle.id, 0, d.shuffle.seed.ToStr())
  else if a = "add" then
    addToPlaylist(["kind", "collection", "id", m.top.args.id.ToInt()], d.title)
  else if a = "edit" then
    m.editing = not m.editing
    setButtons()
    paintHint()
    if m.editing then focusZone("rows")
  else if a = "rename" then
    renamePlaylist(m.top.args.id, d.title)
  else if a = "delete" then
    askDelete()
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press or m.data = invalid then return false
  if m.zone = "rows" then
    if key = "up" then
      focusZone("buttons")
      return true
    end if
    ' * on a title: move it or take it out. Play plays from it on.
    if own() and key = "options" then
      changeMenu(m.lines.rowItemFocused[0])
      return true
    end if
    if key = "play" then
      if own() then
        x = m.data.items[m.lines.rowItemFocused[0]]
        if x.gone <> true then playFrom(x.kind, x.id)
      else
        f = m.posters.rowItemFocused
        x = m.data.items[f[0] * 7 + f[1]]
        if x.hasFile = true then playFrom("movie", x.id)
      end if
      return true
    end if
    return false
  end if
  if key = "left" and m.btnIndex > 0 then
    m.btnIndex = m.btnIndex - 1
    paintButtons()
    return true
  else if key = "right" and m.btnIndex < m.btns.Count() - 1 then
    m.btnIndex = m.btnIndex + 1
    paintButtons()
    return true
  else if key = "OK" and m.actions.Count() > 0 then
    m.btns[m.btnIndex].pressed = true
    runAction(m.actions[m.btnIndex])
    return true
  else if key = "down" then
    focusZone("rows")
    return true
  end if
  return key = "left" ' up and right: the now-playing card, when it's there
end function
