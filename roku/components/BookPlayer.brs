' Audiobooks: the part of MainScene that plays them, through the same Audio node as the music.
' Screens send musicCmd { book, at } to start one and { bookKey } to run it: "play", "fastforward",
' "rewind" or "speed" (read again from the settings). global.nowPlaying says where it is.
'
' A Roku has no way to play audio faster, so at any speed but normal SignalBox sends the book already
' sped up. That stream starts at the right place and can't be skipped through: a skip asks for a new one.

sub initBook()
  m.book = invalid
  m.bookSave = m.top.FindNode("bookSave")
  m.bookSave.ObserveField("fire", "onBookSave")
  m.bookJump = m.top.FindNode("bookJump")
  m.bookJump.ObserveField("fire", "onBookJump")
  m.audio.ObserveField("position", "onBookPosition")
end sub

sub playBook(book as object, at as dynamic)
  if book.tracks = invalid or book.tracks.Count() = 0 then return
  stopMusic() ' also leaves another book, keeping its place
  m.book = book
  m.bookTries = 0
  m.bookConvert = false
  m.bookSave.control = "start"
  from = 0
  if at <> invalid then from = at
  loadBook(from)
end sub

' Plays from this many seconds into the book, in whichever of its files that is
sub loadBook(at as dynamic)
  b = m.book
  if at > b.durationSec - 1 then at = b.durationSec - 1
  if at < 0 then at = 0
  i = 0
  for k = 0 to b.tracks.Count() - 1
    if at >= b.tracks[k].start then i = k
  end for
  t = b.tracks[i]
  into = at - t.start
  m.bookTrack = i
  m.bookRate = bookSpeed()
  m.bookOver = false
  cn = CreateObject("roSGNode", "ContentNode")
  cn.title = b.title
  ' bookWant: where it's on its way to. Until it's there the player's own clock can't be trusted.
  m.bookWant = at
  m.bookLoadedAt = at
  m.bookLast = at
  m.bookTicks = 0
  if t.direct = true and m.bookRate = 1 and not m.bookConvert then
    m.bookBase = t.start
    m.bookSeek = into
    cn.url = mediaUrl(t.stream)
    cn.streamFormat = t.format
    if into >= 1 then cn.playStart = Int(into)
  else
    m.bookBase = t.start + Int(into)
    m.bookSeek = 0
    cn.url = mediaUrl(t.convert + "&start=" + Int(into).ToStr() + "&speed=" + speedText(m.bookRate))
    cn.streamFormat = "mp3"
  end if
  m.audio.control = "stop"
  m.audio.content = cn
  m.audio.control = "play"
  m.bookPaused = false
  tellBook(true)
end sub

' Seconds into the whole book
function bookPos() as dynamic
  if m.bookWant <> invalid then return m.bookWant
  p = m.audio.position
  if p = invalid then p = 0
  return m.bookBase + p * m.bookRate
end function

sub onBookPosition()
  if m.book = invalid then return
  p = m.audio.position
  if p = invalid then return
  if m.audio.state <> "playing" or p <= 0 then return
  if m.bookWant <> invalid and m.bookJump.control <> "start" then
    if p >= m.bookSeek - 5 and p <= m.bookSeek + 20 then
      m.bookWant = invalid ' it's there
      saveBook(false)
    else
      ' It started from the top of the file: go to the place, and ask again if that didn't take
      if m.bookTicks Mod 10 = 0 then m.audio.seek = m.bookSeek
      m.bookTicks = m.bookTicks + 1
    end if
  end if
  if m.bookWant = invalid then
    m.bookLast = bookPos()
    if m.bookLast > m.bookLoadedAt + 20 then m.bookTries = 0
  end if
  tellBook(false)
end sub

sub onBookState(st as string)
  if st = "paused" then
    m.bookPaused = true
    saveBook(false)
    tellBook(true)
  else if st = "playing" then
    m.bookPaused = false
    tellBook(true)
  else if st = "finished" or st = "error" then
    t = m.book.tracks[m.bookTrack]
    at = m.bookLast
    if m.bookWant <> invalid then at = m.bookWant
    ' Stopped well before the end of the file: the connection broke, or this Roku can't play the file.
    ' Carry on from the same place, the second time with SignalBox converting it.
    ' (Stopping there again means the file really is that short: on to the next one.)
    if st = "error" or (at < t.start + t.duration - 20 and m.bookTries = 0) then
      m.bookTries = m.bookTries + 1
      if m.bookTries > 3 then
        m.bookWant = at
        stopBook(true)
        showToast("That book didn't play", "Check that Audiobookshelf is running", "bad")
      else
        if m.bookTries > 1 then m.bookConvert = true
        loadBook(at)
      end if
    else if m.bookTrack < m.book.tracks.Count() - 1 then
      loadBook(m.book.tracks[m.bookTrack + 1].start)
    else
      saveBook(true)
      m.bookOver = true
      apiCall("booknext:" + m.book.id, "GET", "/api/tv/books/item/" + m.book.id + "/next")
    end if
  end if
end sub

' A book has ended, and this is the next one in its series. There's none if it's the last one, or if they turned that off.
sub onBookNext(id as string, r as object)
  if m.book = invalid or m.bookOver <> true or id <> "booknext:" + m.book.id then return ' they went on to something else
  old = m.book
  stopBook(false)
  if not r.ok or r.data.next = invalid or r.data.next.tracks.Count() = 0 then
    showToast("That's the end", old.title)
    return
  end if
  b = r.data.next
  at = 0
  if b.progress <> invalid and b.progress.done <> true then at = b.progress.pos
  playBook(b, at)
  showToast("Next in the series", b.title)
  ' The finished book's page makes way for the new one's
  if m.stack.Count() > 1 then
    top = m.stack.Peek()
    if top.subtype() = "BookScreen" and top.args.id = old.id then
      m.stack.Pop()
      top.leaving = true
      m.screens.RemoveChild(top)
      push("BookScreen", { id: b.id })
    end if
  end if
end sub

' Their place in the book, the same one the web app uses
sub saveBook(done as boolean)
  if m.book = invalid then return
  dur = Int(m.book.durationSec)
  at = Int(bookPos())
  if done then at = dur
  apiCall("bookpos", "POST", "/api/tv/progress", { key: "book:" + m.book.id, pos: at, dur: dur, done: done })
end sub

sub onBookSave()
  if m.book <> invalid and m.audio.state = "playing" then saveBook(false)
end sub

sub stopBook(keep as boolean)
  if m.book = invalid then return
  if keep then saveBook(false)
  m.book = invalid ' first, so the player stopping isn't taken for the end of the file
  m.bookWant = invalid
  m.bookSave.control = "stop"
  m.bookJump.control = "stop"
  m.audio.control = "stop"
  m.global.nowPlaying = {}
  m.top.FindNode("np").visible = false
end sub

sub bookKey(key as string)
  if m.bookOver = true then return ' the next one is on its way
  if key = "play" then
    if m.audio.state = "playing" then m.audio.control = "pause" else m.audio.control = "resume"
  else if key = "speed" then
    if bookSpeed() <> m.bookRate then loadBook(bookPos())
  else
    ' Skips add up while the button is pressed again, and then it jumps once
    by_ = 30
    if key = "rewind" then by_ = -30
    at = bookPos() + by_
    if at > m.book.durationSec - 1 then at = m.book.durationSec - 1
    if at < 0 then at = 0
    m.bookWant = at
    m.bookJump.control = "stop"
    m.bookJump.control = "start"
    tellBook(true)
  end if
end sub

sub onBookJump()
  if m.book = invalid then return
  m.bookJump.control = "stop"
  at = m.bookWant
  if at = invalid then return
  t = m.book.tracks[m.bookTrack]
  ' In the same file, as it is: just move. Anything else starts a new stream.
  if t.direct = true and m.bookRate = 1 and not m.bookConvert and at >= t.start and at < t.start + t.duration and (m.audio.state = "playing" or m.audio.state = "paused") then
    m.bookSeek = at - t.start
    m.bookLoadedAt = at
    m.bookTicks = 1
    m.audio.seek = m.bookSeek
    if m.bookSeek < 1 then m.bookSeek = 0
  else
    loadBook(at)
  end if
end sub

' For the book's page, and the card in the corner everywhere else
sub tellBook(card as boolean)
  b = m.book
  at = bookPos()
  chapter = ""
  for each c in b.chapters
    if at >= c.start and at < c.end then chapter = c.title
  end for
  m.global.nowPlaying = { id: "book:" + b.id, book: b.id, album: "", at: at, paused: m.bookPaused }
  if chapter <> m.bookChapter then card = true
  m.bookChapter = chapter
  if not card then return
  ' Its own page shows all of this already
  if m.stack.Count() > 0 then
    top = m.stack.Peek()
    if top.subtype() = "BookScreen" and top.args.id = b.id then
      m.top.FindNode("np").visible = false
      return
    end if
  end if
  how = "Playing"
  if m.bookPaused then how = "Paused"
  if chapter = "" then chapter = orEmpty(b.author)
  m.top.FindNode("np").visible = true
  m.npHide.control = "stop"
  m.npHide.control = "start"
  m.top.FindNode("npArt").uri = mediaUrl(b.cover)
  m.top.FindNode("npTitle").text = b.title
  m.top.FindNode("npSub").text = how + " · " + chapter
end sub
