sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  roomForCard(["kicker", "title"])
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 60)
  m.top.FindNode("facts").font = fnt("regular", 28)
  m.top.FindNode("about").font = fnt("regular", 24)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("now").font = fnt("mono", 26)
  m.top.FindNode("left").font = fnt("mono", 26)
  m.top.FindNode("chapter").font = fnt("regular", 26)
  m.list = m.top.FindNode("chapters")
  m.list.ObserveField("itemSelected", "onChapter")
  m.btns = []
  m.btnIndex = 0
  m.zone = "buttons"
  m.at = 0
  m.chapterOn = -1
  m.playText = ""
  m.global.ObserveField("nowPlaying", "onNow")
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.picker <> invalid then
    m.picker.takeFocus = true
    return
  end if
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    apiCall("book", "GET", "/api/tv/books/item/" + m.top.args.id)
  end if
  focusZone(m.zone)
end sub
sub onResumed()
  onNow()
end sub
sub onLeaving()
  m.global.UnobserveField("nowPlaying")
end sub

sub handleApi(id as string, r as object)
  if id <> "book" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  status.text = ""
  b = r.data
  m.data = b
  m.top.FindNode("cover").uri = mediaUrl(b.cover)
  m.top.FindNode("title").text = b.title
  if orEmpty(b.series) <> "" then m.top.FindNode("kicker").text = UCase(b.series)
  facts = []
  if orEmpty(b.author) <> "" then facts.Push(b.author)
  if orEmpty(b.narrator) <> "" then facts.Push("Read by " + b.narrator)
  if b.durationSec > 0 then facts.Push(minutesText(b.durationSec))
  if orEmpty(b.publishedYear) <> "" then facts.Push(orEmpty(b.publishedYear))
  m.top.FindNode("facts").text = facts.Join(" · ")
  m.top.FindNode("about").text = orEmpty(b.description)
  if b.tracks.Count() = 0 then
    status.text = "This one is an ebook, so there's nothing to listen to."
    return
  end if
  if b.progress <> invalid and b.progress.done <> true then m.at = b.progress.pos
  box_ = m.top.FindNode("buttons")
  for each d in ["play", "rewind", "fastforward", "speed", "over"]
    n = box_.CreateChild("SbButton")
    n.minWidth = 150
    n.AddFields({ act: d })
    if d = "play" then n.icon = "play"
    if d = "rewind" then n.text = "-30 s"
    if d = "fastforward" then n.text = "+30 s"
    if d = "over" then n.text = "Start over"
    m.btns.Push(n)
  end for
  root = CreateObject("roSGNode", "ContentNode")
  i = 0
  for each c in b.chapters
    i = i + 1
    item(root, { title: c.title, num: i.ToStr(), artist: "", len: clockText(c.start), now: false })
  end for
  m.list.content = root
  m.top.FindNode("place").visible = true
  onNow()
  paint()
  focusZone(m.zone)
end sub

' Whether this book is the one that's on
function mine() as boolean
  np = m.global.nowPlaying
  return m.data <> invalid and np <> invalid and np.book <> invalid and np.book = m.data.id
end function

sub onNow()
  if m.data = invalid then return
  if mine() then
    m.at = m.global.nowPlaying.at
  else if m.at > m.data.durationSec - 2 then
    m.at = 0 ' finished: from the top again
  end if
  paint()
end sub

sub paint()
  if m.btns.Count() = 0 then return
  b = m.data
  text = "Play"
  if mine() then
    if m.global.nowPlaying.paused <> true then text = "Pause"
  else if m.at > 10 then
    text = "Resume at " + clockText(m.at)
  end if
  speed = "Speed " + speedText(bookSpeed()) + "x"
  if text <> m.playText or speed <> m.speedText then
    m.playText = text
    m.speedText = speed
    m.btns[0].icon = "play"
    if text = "Pause" then m.btns[0].icon = "pause"
    m.btns[0].text = text
    m.btns[3].text = speed
    x = 0
    for each n in m.btns
      n.translation = [x, 0]
      x = x + n.width + 14
    end for
  end if
  over = m.btns[4]
  over.visible = m.at > 10
  if not over.visible and m.btnIndex = 4 then
    m.btnIndex = 0
    if m.zone = "buttons" then paintButtons()
  end if
  on = -1
  for i = 0 to b.chapters.Count() - 1
    if m.at >= b.chapters[i].start and m.at < b.chapters[i].end then on = i
  end for
  ' The bar is the chapter you're in, or the whole book if it has none
  from_ = 0
  length = b.durationSec
  name = ""
  if on >= 0 then
    from_ = b.chapters[on].start
    length = b.chapters[on].end - from_
    what = "book"
    if b.podcast <> invalid then what = "episode"
    name = b.chapters[on].title + "  ·  " + clockText(b.durationSec - m.at) + " left in the " + what
  end if
  share = 0
  if length > 0 then share = (m.at - from_) / length
  if share > 1 then share = 1
  m.top.FindNode("fill").width = Int(1640 * share)
  m.top.FindNode("now").text = clockText(m.at - from_)
  m.top.FindNode("left").text = "-" + clockText(from_ + length - m.at)
  m.top.FindNode("chapter").text = name
  if on <> m.chapterOn then
    if m.chapterOn >= 0 then m.list.content.GetChild(m.chapterOn).now = false
    m.chapterOn = on
    if on >= 0 then m.list.content.GetChild(on).now = true
    ' Down from the buttons lands on the chapter you're in
    if m.zone = "buttons" and on >= 0 then m.list.jumpToItem = on
  end if
end sub

sub paintButtons()
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "buttons" and i = m.btnIndex)
    m.btns[i].primary = (i = 0)
  end for
end sub

sub focusZone(z as string)
  if z = "chapters" and m.list.content <> invalid and m.list.content.GetChildCount() > 0 then
    m.zone = "chapters"
    m.list.SetFocus(true)
  else
    m.zone = "buttons"
    m.top.FindNode("buttons").SetFocus(true)
  end if
  paintButtons()
end sub

sub play(at as dynamic)
  b = m.data
  m.global.musicCmd = { book: { id: b.id, title: b.title, author: b.author, cover: b.cover, durationSec: b.durationSec, tracks: b.tracks, chapters: b.chapters }, at: at }
end sub

sub onChapter()
  play(m.data.chapters[m.list.itemSelected].start)
end sub

sub press(act as string)
  if act = "play" then
    if mine() then m.global.musicCmd = { bookKey: "play" } else play(m.at)
  else if act = "over" then
    m.btnIndex = 0
    paintButtons()
    play(0)
  else if act = "speed" then
    openSpeeds()
  else if mine() then
    m.global.musicCmd = { bookKey: act }
  else
    by_ = 30
    if act = "rewind" then by_ = -30
    m.at = m.at + by_
    if m.at > m.data.durationSec - 3 then m.at = m.data.durationSec - 3
    if m.at < 0 then m.at = 0
    paint()
  end if
end sub

sub openSpeeds()
  names = []
  at = 0
  for each s in bookSpeeds()
    if s = bookSpeed() then at = names.Count()
    if s = 1 then names.Push("Normal") else names.Push(speedText(s) + "x")
  end for
  p = m.top.CreateChild("SbPicker")
  p.kicker = "SPEED"
  p.title = "How fast should it read?"
  p.current = at
  p.items = names
  p.ObserveField("selected", "onSpeed")
  p.ObserveField("closed", "closeSpeeds")
  paintAccent(p)
  m.picker = p
  p.takeFocus = true
end sub

sub onSpeed()
  s = bookSpeeds()[m.picker.selected]
  closeSpeeds()
  regSet("bookSpeed", speedText(s))
  if mine() then m.global.musicCmd = { bookKey: "speed" }
  paint()
end sub

sub closeSpeeds()
  p = m.picker
  m.picker = invalid
  focusZone("buttons")
  m.top.RemoveChild(p)
end sub

function onKeyEvent(key as string, press_ as boolean) as boolean
  if not press_ then return false
  if m.btns.Count() = 0 then return false
  ' Play on the remote starts this book when it isn't on yet
  if key = "play" and not mine() then
    play(m.at)
    return true
  end if
  if m.zone = "buttons" then
    last = 4
    if not m.btns[4].visible then last = 3
    if key = "left" and m.btnIndex > 0 then
      m.btnIndex = m.btnIndex - 1
      paintButtons()
    else if key = "right" and m.btnIndex < last then
      m.btnIndex = m.btnIndex + 1
      paintButtons()
    else if key = "OK" then
      press(m.btns[m.btnIndex].act)
    else if key = "down" then
      focusZone("chapters")
    else
      return key = "left" ' up and right: the now-playing card, when it's there
    end if
    return true
  end if
  ' A long book has a lot of chapters above the one you're in, so Left goes straight back to the buttons
  if key = "up" or key = "left" then
    focusZone("buttons")
    return true
  end if
  return false
end function
