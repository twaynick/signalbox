sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 72)
  m.top.FindNode("facts").font = fnt("regular", 30)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.songs = m.top.FindNode("songs")
  m.songs.ObserveField("itemSelected", "onSong")
  m.btns = []
  box_ = m.top.FindNode("buttons")
  x = 0
  for each b in [{ text: "Play", icon: "play" }, { text: "Shuffle", icon: "" }]
    n = box_.CreateChild("SbButton")
    if b.icon <> "" then n.icon = b.icon
    n.text = b.text
    n.translation = [x, 0]
    x = x + n.width + 16
    m.btns.Push(n)
  end for
  m.btnIndex = 0
  m.zone = "buttons"
  m.global.ObserveField("nowPlaying", "markPlaying")
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    apiCall("album", "GET", "/api/tv/music/album/" + m.top.args.id)
  end if
  focusZone(m.zone)
end sub
sub onResumed()
end sub
sub onLeaving()
  m.global.UnobserveField("nowPlaying")
end sub

sub focusZone(z as string)
  if z = "songs" and m.songs.content <> invalid and m.songs.content.GetChildCount() > 0 then
    m.zone = "songs"
    m.songs.SetFocus(true)
  else
    m.zone = "buttons"
    m.top.FindNode("buttons").SetFocus(true)
  end if
  paintButtons()
end sub

sub paintButtons()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "buttons" and i = m.btnIndex)
    m.btns[i].primary = (i = 0)
  end for
end sub

sub handleApi(id as string, r as object)
  if id <> "album" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  status.text = ""
  a = r.data
  m.data = a
  m.top.FindNode("cover").uri = mediaUrl(a.cover)
  m.top.FindNode("title").text = a.title
  total = 0
  for each s in a.songs
    total = total + s.duration
  end for
  facts = [a.artist]
  if a.year <> invalid then facts.Push(a.year.ToStr())
  if a.genre <> invalid and a.genre <> "" then facts.Push(a.genre)
  facts.Push(a.songs.Count().ToStr() + " songs")
  if total > 0 then facts.Push(minutesText(total))
  m.top.FindNode("facts").text = facts.Join(" · ")
  root = CreateObject("roSGNode", "ContentNode")
  i = 0
  for each s in a.songs
    i = i + 1
    num = i
    if s.track <> invalid then num = s.track
    artist = ""
    if s.artist <> invalid and s.artist <> a.artist then artist = s.artist
    item(root, { title: s.title, num: num.ToStr(), artist: artist, len: clockText(s.duration), sid: s.id, now: false })
  end for
  m.songs.content = root
  ' Not when they came from the artist's page: Back goes there
  if orEmpty(a.artistId) <> "" and a.artistId <> orEmpty(m.top.args.artist) and m.btns.Count() = 2 then
    last = m.btns[1]
    n = m.top.FindNode("buttons").CreateChild("SbButton")
    n.icon = "profile"
    n.text = "Go to artist"
    n.translation = [last.translation[0] + last.width + 16, 0]
    m.btns.Push(n)
  end if
  markPlaying()
  focusZone(m.zone)
end sub

' The song that's playing (from this album) is drawn in the accent colour
sub markPlaying()
  if m.songs.content = invalid then return
  np = m.global.nowPlaying
  for i = 0 to m.songs.content.GetChildCount() - 1
    c = m.songs.content.GetChild(i)
    on = np <> invalid and np.id <> invalid and np.id = c.sid
    if c.now <> on then c.now = on
  end for
end sub

function queue(order as object) as object
  out = []
  cover = mediaUrl(m.data.cover)
  for each k in order
    s = m.data.songs[k]
    out.Push({ id: s.id, title: s.title, artist: s.artist, album: m.data.id, url: mediaUrl(s.stream), format: s.format, cover: cover })
  end for
  return out
end function

sub playFrom(i as integer, shuffle as boolean)
  if m.data = invalid or m.data.songs.Count() = 0 then return
  order = []
  for k = 0 to m.data.songs.Count() - 1
    order.Push(k)
  end for
  if shuffle then
    for k = order.Count() - 1 to 1 step -1
      j = Rnd(k + 1) - 1
      t = order[k]
      order[k] = order[j]
      order[j] = t
    end for
  end if
  m.global.musicCmd = { queue: queue(order), index: i }
end sub

sub onSong()
  playFrom(m.songs.itemSelected, false)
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
      if m.btnIndex = 2 then go("ArtistScreen", { id: m.data.artistId }) else playFrom(0, m.btnIndex = 1)
      return true
    else if key = "down" then
      focusZone("songs")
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
