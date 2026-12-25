sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  paintAccent(m.top)
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("heading").font = fnt("mono", 26)
  m.top.FindNode("name").font = fnt("bold", 72)
  m.top.FindNode("facts").font = fnt("regular", 30)
  m.top.FindNode("initials").font = fnt("mono", 80)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.rows = m.top.FindNode("rows")
  m.rows.ObserveField("rowItemSelected", "onAlbum")
  m.perRow = 7
  m.btns = []
  x = 0
  for each b in [{ text: "Play", icon: "play" }, { text: "Shuffle", icon: "shuffle" }]
    n = m.top.FindNode("buttons").CreateChild("SbButton")
    n.icon = b.icon
    n.text = b.text
    n.translation = [x, 0]
    x = x + n.width + 16
    m.btns.Push(n)
  end for
  m.btns[0].primary = true
  m.btnIndex = 0
  m.zone = "buttons"
  m.asking = false
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    apiCall("artist", "GET", "/api/tv/music/artist/" + m.top.args.id)
  end if
  focusZone(m.zone)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub focusZone(z as string)
  if z = "albums" and m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then
    m.zone = "albums"
    m.rows.SetFocus(true)
  else
    m.zone = "buttons"
    m.top.FindNode("buttons").SetFocus(true)
  end if
  paintButtons()
end sub

sub paintButtons()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "buttons" and i = m.btnIndex)
  end for
end sub

sub handleApi(id as string, r as object)
  if id = "songs" then
    onSongs(r)
    return
  end if
  if id <> "artist" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  status.text = ""
  a = r.data
  m.data = a
  m.top.FindNode("name").text = a.name
  if orEmpty(a.cover) <> "" then
    m.top.FindNode("photo").uri = mediaUrl(a.cover)
  else
    m.top.FindNode("photo").uri = "pkg:/images/poster_blank.png"
    m.top.FindNode("initials").text = UCase(Left(a.name, 1))
  end if
  songs = 0
  root = CreateObject("roSGNode", "ContentNode")
  line = invalid
  for i = 0 to a.albums.Count() - 1
    if i mod m.perRow = 0 then line = root.CreateChild("ContentNode")
    x = a.albums[i]
    songs = songs + x.songs
    item(line, { title: x.title, HDPosterUrl: mediaUrl(x.cover), ShortDescriptionLine1: orEmpty(x.year), sid: x.id, round: false })
  end for
  facts = [countText(a.albums.Count(), "album", "albums")]
  if songs > 0 then facts.Push(countText(songs, "song", "songs"))
  m.top.FindNode("facts").text = facts.Join(" · ")
  m.rows.content = root
  m.top.FindNode("who").visible = true
  if mayFocus() then focusZone(m.zone)
end sub

' Play and Shuffle ask for every song first
sub playAll(shuffle as boolean)
  if m.data = invalid or m.asking then return
  m.asking = true
  m.shuffle = shuffle
  apiCall("songs", "GET", "/api/tv/music/artist/" + m.data.id + "/songs")
end sub

sub onSongs(r as object)
  m.asking = false
  if not r.ok then
    showToast("Couldn't play that", errorText(r))
    return
  end if
  ' They went on to something else while it loaded
  if not m.top.visible or m.top.GetParent() = invalid then return
  q = []
  for each s in r.data.songs
    q.Push({ id: s.id, title: s.title, artist: s.artist, album: s.albumId, url: mediaUrl(s.stream), format: s.format, cover: mediaUrl(s.cover) })
  end for
  if q.Count() = 0 then
    showToast("Couldn't play that", "No songs found.")
    return
  end if
  if m.shuffle then
    for k = q.Count() - 1 to 1 step -1
      j = Rnd(k + 1) - 1
      t = q[k]
      q[k] = q[j]
      q[j] = t
    end for
  end if
  m.global.musicCmd = { queue: q, index: 0 }
end sub

sub onAlbum()
  f = m.rows.rowItemSelected
  x = m.rows.content.GetChild(f[0]).GetChild(f[1])
  go("AlbumScreen", { id: x.sid, artist: m.data.id })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.zone = "buttons" then
    if key = "left" and m.btnIndex > 0 then
      m.btnIndex = m.btnIndex - 1
      focusZone("buttons")
      return true
    else if key = "right" and m.btnIndex < m.btns.Count() - 1 then
      m.btnIndex = m.btnIndex + 1
      focusZone("buttons")
      return true
    else if key = "OK" then
      playAll(m.btnIndex = 1)
      return true
    else if key = "down" then
      focusZone("albums")
      return true
    end if
    return key = "left" ' up and right: the now-playing card, when it's there
  end if
  if key = "up" then
    focusZone("buttons")
    return true
  end if
  return false
end function
