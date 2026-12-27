' Watching together, the Roku's side (the server's is src/together.js). Part of PlayerScreen.
'
' The server says where the video should be and whether it runs. A Roku can't play a bit faster or slower to get there,
' so the others follow the Roku that's furthest behind, and one that's ahead pauses for a moment.
' m.tg is invalid when they watch alone.

sub tgBegin()
  code = orEmpty(m.top.args.together)
  if code = "" then return
  m.tg = {
    path: "/api/tv/together/" + code, me: orEmpty(m.top.args.tgme), room: invalid, cue: -1,
    ageAt: 0, heardAt: nowMs(), ' the room's clock when we last heard, and when that was
    want: "", wantClock: CreateObject("roTimespan"), ' what we last told the video to do: anything else came from the remote
    landing: false, dest: 0.0, landPos: 100000.0, landClock: CreateObject("roTimespan"), ' on the way to a new place, out of sight and silent
    holdFor: 0, holdClock: CreateObject("roTimespan"), playClock: CreateObject("roTimespan"),
    tick: CreateObject("roTimespan"), lastPos: -1.0, posClock: CreateObject("roTimespan"),
    said: "", saidClock: CreateObject("roTimespan"), slow: false, slowClock: CreateObject("roTimespan"),
    busy: false, acting: false, acts: [], ' acting: what they just did is on its way to the server
    waitDue: false, waitClock: CreateObject("roTimespan"), fails: 0, rejoining: false,
    trip: 0, noted: -1, note: "", noteClock: CreateObject("roTimespan"), begun: false, moving: false, graceFor: 0, graceClock: CreateObject("roTimespan")
  }
  m.top.FindNode("tgTitle").font = fnt("bold", 40)
  m.top.FindNode("tgPeople").font = fnt("semibold", 30)
  m.top.FindNode("tgCodeWord").font = fnt("regular", 28)
  m.top.FindNode("tgCode").font = fnt("mono", 52)
  m.top.FindNode("tgHelp").font = fnt("regular", 26)
  m.top.FindNode("tgNoteText").font = fnt("semibold", 28)
  m.tgTimer = m.top.FindNode("tgTimer")
  m.tgTimer.ObserveField("fire", "tgTick")
  tgJoin()
end sub

sub tgJoin()
  apiCall("tgJoin", "POST", m.tg.path + "/join", { me: m.tg.me, loose: true })
end sub

function tgApi(id as string, r as object) as boolean
  if Left(id, 2) <> "tg" then return false
  if m.tg = invalid then return true
  tg = m.tg
  if id = "tgJoin" then
    tg.rejoining = false
    if not r.ok then
      if tg.room = invalid then showMessage("You can't join this one", errorText(r)) else tgTrouble(r)
      return true
    end if
    first = tg.room = invalid
    tgTake(r)
    if m.tg = invalid then return true
    if first then
      m.tgTimer.control = "start"
      tgWait()
      requestPlan()
    end if
  else if id = "tgWait" then
    if r.ok then
      tg.fails = 0
      tgTake(r)
      if m.tg <> invalid then tgWait()
    else
      tgTrouble(r)
      if m.tg <> invalid then
        tg.waitDue = true
        tg.waitClock.Mark()
      end if
    end if
  else if id = "tgSync" then
    tg.busy = false
    tg.acting = false
    if r.ok then tgTake(r) else tgTrouble(r)
    if m.tg <> invalid and tg.acts.Count() > 0 then tgTell(tg.acts.Shift())
  else if id = "tgFriends" then
    if r.ok then tgPickFriend(r.data.friends) else showToast("Couldn't open that", errorText(r))
  else if id = "tgAsk" then
    if r.ok then
      showToast("Asked " + m.tgAsked)
      tgTake(r)
    else
      showToast("Couldn't ask " + m.tgAsked, errorText(r))
    end if
  end if
  return true
end function

' One call is always open, so a pause on another screen gets here straight away
sub tgWait()
  apiCall("tgWait", "GET", m.tg.path + "/wait?me=" + m.tg.me + "&rev=" + m.tg.room.rev.ToStr())
end sub

sub tgTrouble(r as object)
  tg = m.tg
  if r.status = 404 then
    showToast("Watching together ended", "Your video carries on by itself")
    tgEnd()
    if m.video.state = "paused" then m.video.control = "resume"
  else if r.status = 409 and not tg.rejoining then ' away too long: come back in
    tg.rejoining = true
    tgJoin()
  else
    tg.fails = tg.fails + 1
  end if
end sub

sub tgEnd()
  m.tgTimer.control = "stop"
  m.video.mute = false
  m.tg = invalid
  m.top.FindNode("tgPanel").visible = false
  m.top.FindNode("tgNote").visible = false
end sub

sub tgLeave()
  if m.tg = invalid then return
  if not m.tg.moving and m.tg.room <> invalid then apiCall("tgLeave", "POST", m.tg.path + "/leave", { me: m.tg.me })
  tgEnd()
end sub

' ---------- What the server says ----------

sub tgTake(r as object)
  tg = m.tg
  v = r.data
  if v = invalid or v.rev = invalid then return
  ' They just paused or skipped here, and the server hadn't heard when it said this. It would undo what they did.
  if tg.acting or tg.acts.Count() > 0 then return
  if tg.room <> invalid and v.now < tg.room.now then return ' answers can overtake each other
  took = 0
  if v.took <> invalid then took = v.took
  trip = (r.ms - took) / 2.0
  if trip < 0 then trip = 0
  if tg.room <> invalid and v.rev = tg.room.rev and trip > 600 then return ' too slow to set the clock by, and nothing new
  tg.room = v
  tg.me = v.me
  tg.ageAt = Int(v.age + trip)
  tg.heardAt = r.at
  tg.trip = Int(trip)
  if v.note <> invalid then
    if v.note.n > tg.noted and tg.noted >= 0 then
      tg.note = v.note.text
      tg.noteClock.Mark()
    end if
    tg.noted = v.note.n
  else if tg.noted < 0 then
    tg.noted = 0
  end if
  if v.key <> tgKey() then
    if not tg.moving and m.global.sleepEnd = true and nearEnd() then
      ' The others go on to the next one, but this one is to stop after the credits
      tgLeave()
      showToast("The others went on", "It stops here after this one")
      if m.video.state = "paused" then m.video.control = "resume"
      return
    end if
    if not tg.moving then
      m.onward = true
      tg.moving = true
      go("PlayerScreen", { kind: v.kind, id: v.id.ToStr(), from: -1, together: m.top.args.together, tgme: tg.me }, true)
    end if
    return
  end if
  tgPaint()
end sub

function tgKey() as string
  return m.top.args.kind + ":" + m.top.args.id
end function

' How long the room's clock has been running, in ms
function tgAge() as integer
  return m.tg.ageAt + tgSince()
end function

function tgSince() as integer
  gone = nowMs() - m.tg.heardAt
  if gone < 0 then return 0 ' the TV's own clock was just put right
  if gone > 60000 then return 60000
  return gone
end function

function tgDue() as boolean
  return m.tg.room.running = true and tgAge() >= 0
end function

' Where the video should be right now
function tgTarget() as float
  at = m.tg.room.pos
  if tgDue() then at = at + tgAge() / 1000.0
  d = duration()
  if d > 0 and at > d then at = d
  return at
end function

' Where it is. The Roku says so a few times a second, so add the time since.
function tgPos() as float
  p = m.video.position
  if m.video.state = "playing" then
    more = m.tg.tick.TotalMilliseconds() / 1000.0
    if more > 0.5 then more = 0.5
    p = p + more
  end if
  return p
end function

' ---------- Keeping in step ----------

' The video is on its way to a new place. It has to play for a moment to get there, so that happens silently.
sub tgLand(dest as float)
  tg = m.tg
  tg.landing = true
  tg.dest = dest
  tg.landClock.Mark()
  tg.lastPos = -1
  tg.landPos = 100000.0
  tg.holdFor = 0
  tg.want = "play"
  m.video.mute = true
end sub

sub tgJump(dest as float)
  tgLand(dest)
  m.video.seek = dest
  if m.video.state = "paused" then m.video.control = "resume"
end sub

sub tgPause()
  m.tg.want = "pause"
  m.tg.wantClock.Mark()
  m.video.control = "pause"
end sub

sub tgResume()
  m.tg.want = "play"
  m.tg.wantClock.Mark()
  m.tg.lastPos = -1
  m.video.control = "resume"
end sub

sub tgTick()
  tg = m.tg
  if tg = invalid or tg.room = invalid or tg.moving then return
  if tg.waitDue and tg.waitClock.TotalMilliseconds() > 1000 * (1 + 2 * tg.fails) then
    tg.waitDue = false
    tgWait()
  end if
  tgPaintNote()
  if m.plan = invalid or m.video.content = invalid then
    tgTell()
    return
  end if
  s = m.video.state
  if s = "finished" or s = "error" then
    tgTell()
    return
  end if
  target = tgTarget()
  if tg.cue <> tg.room.cue then ' a new place for everyone
    tg.cue = tg.room.cue
    at = tgPos()
    if tg.landing then at = tg.dest
    if Abs(at - target) > 1 then tgJump(target)
    s = m.video.state
  end if
  if tg.landing then
    ' It's there once the picture moves near the place asked for
    p = m.video.position
    moved = p - tg.landPos
    tg.landPos = p
    if (moved > 0.02 and moved < 1 and Abs(p - tg.dest) < 12) or (s = "playing" and tg.landClock.TotalMilliseconds() > 15000) then
      tg.landing = false
      m.video.mute = false
      if not tgDue() or s = "paused" or tgPos() - target > 0.4 then tgPause()
    else if s = "paused" and tg.landClock.TotalMilliseconds() > 700 and moved <= 0 then
      m.video.control = "resume"
      tg.landClock.Mark()
    end if
  else if tgDue() then
    off = tgPos() - target
    if s = "paused" and tg.want = "pause" and tg.holdClock.TotalMilliseconds() >= tg.holdFor then
      tg.holdFor = 0
      tgResume()
    else if s = "playing" and Abs(off) > 10 then
      tgJump(target)
    else if s = "playing" and off > 0.4 and tg.playClock.TotalMilliseconds() > 2500 then
      tg.holdFor = Int(off * 1000)
      tg.holdClock.Mark()
      tgPause()
    end if
  else if s = "playing" and tg.graceClock.TotalMilliseconds() >= tg.graceFor then
    tgPause()
  end if
  tgTell()
end sub

' The remote's own play, pause and skipping go through the TV's player, so watch what it does and tell the others
sub tgOnState(s as string)
  tg = m.tg
  if tg = invalid or tg.room = invalid then return
  if s = "playing" then tg.playClock.Mark()
  if tg.landing or tg.moving then return
  if s = "paused" and tg.want = "play" and tg.wantClock.TotalMilliseconds() > 700 then
    tg.want = "pause"
    tg.wantClock.Mark()
    tg.room.pos = m.video.position
    tg.room.paused = true
    tg.room.running = false
    tgAct({ act: "pause" })
  else if s = "playing" and tg.want = "pause" and tg.holdFor > 0 and tg.room.running = true then
    ' It was waiting for the others for a moment, which looks like playing. So they meant pause, and the TV took it for play.
    tgPause()
    tg.holdFor = 0
    tg.room.pos = m.video.position
    tg.room.paused = true
    tg.room.running = false
    tgAct({ act: "pause" })
  else if s = "playing" and tg.want = "pause" and tg.wantClock.TotalMilliseconds() > 700 then
    tg.want = "play"
    tg.wantClock.Mark()
    tg.holdFor = 0
    tg.graceFor = 3000 ' it runs already: don't stop it before the server has had time to say so
    tg.graceClock.Mark()
    tg.lastPos = -1
    if Abs(m.video.position - tg.room.pos) > 3 and tg.room.paused = true then tgAct({ act: "seek", to: m.video.position })
    if tg.room.paused = true then tgAct({ act: "play" })
    tg.room.paused = false
  end if
end sub

sub tgOnPosition()
  tg = m.tg
  tg.tick.Mark()
  p = m.video.position
  ' A pause so soon after a jump that the TV missed it
  if not tg.landing and m.video.state = "paused" and tg.want = "pause" and tg.wantClock.TotalMilliseconds() < 3000 and tg.lastPos >= 0 and p - tg.lastPos > 0.1 and p - tg.lastPos < 1 then m.video.control = "pause"
  if m.video.state = "paused" then tg.lastPos = p
  if tg.landing or tg.moving or m.video.state <> "playing" then return
  if tg.lastPos >= 0 then
    moved = p - tg.lastPos
    if moved < -1.5 or moved > tg.posClock.TotalMilliseconds() / 1000.0 + 2.5 then
      tgAct({ act: "seek", to: p })
      tg.graceFor = 3000
      tg.graceClock.Mark()
    end if
  end if
  tg.lastPos = p
  tg.posClock.Mark()
end sub

' OK before it has started, and Start on the panel
sub tgPress()
  if m.tg.room <> invalid and m.tg.room.paused = true then tgAct({ act: "play" })
end sub

' Skipping an intro: everyone goes
sub seekVideo(dest as float)
  if m.tg <> invalid and m.tg.room <> invalid then tgAct({ act: "seek", to: dest }) else m.video.seek = dest
end sub

sub tgAct(act as object)
  if m.tg.busy then m.tg.acts.Push(act) else tgTell(act)
end sub

function tgState() as string
  tg = m.tg
  s = m.video.state
  if s = "finished" then return "ended"
  if tg.landing or m.plan = invalid then return "loading"
  if s = "paused" then return "ready"
  if s = "playing" then
    if tgDue() or tg.graceClock.TotalMilliseconds() < tg.graceFor then return "playing"
    return "ready"
  end if
  if s = "buffering" and tgDue() and (tg.said = "playing" or tg.said = "stalled") then
    if not tg.slow then
      tg.slow = true
      tg.slowClock.Mark()
    end if
    if tg.slowClock.TotalMilliseconds() < 700 then return tg.said
    return "stalled"
  end if
  return "loading"
end function

' Checks in: at once when something changed, otherwise every 2 seconds
sub tgTell(act = invalid as dynamic)
  tg = m.tg
  if tg.busy then return
  s = tgState()
  if s <> "stalled" and m.video.state <> "buffering" then tg.slow = false
  if act = invalid then
    every = 2000
    if s = "loading" then every = 1000
    if s = tg.said and tg.saidClock.TotalMilliseconds() < every then return
  end if
  at = tgPos()
  if tg.landing then at = tg.dest
  ' heard and later say when this position was true: it takes a moment to get to the server
  body = { me: tg.me, key: tgKey(), cue: tg.cue, pos: at, dur: duration(), state: s, heard: tg.room.now, later: tg.trip + tgSince() }
  if act <> invalid then body.Append(act)
  tg.said = s
  tg.saidClock.Mark()
  tg.busy = true
  tg.acting = act <> invalid
  apiCall("tgSync", "POST", tg.path + "/sync", body)
end sub

' ---------- On screen ----------

sub tgPaint()
  tg = m.tg
  v = tg.room
  lines = []
  for each p in v.people
    word = "Ready"
    if p.state = "loading" then word = "Loading"
    if p.state = "away" then word = "Put the phone away"
    if p.state = "ended" then word = "Finished"
    who = p.name
    if p.me = true then who = who + " (you)"
    lines.Push(who + "  ·  " + word)
  end for
  for each p in v.invited
    lines.Push(p.name + "  ·  Asked")
  end for
  while lines.Count() > 6
    lines.Pop()
  end while
  m.top.FindNode("tgPeople").text = lines.Join(Chr(10))
  m.top.FindNode("tgCode").text = v.code
  y = 110 + 48 * lines.Count()
  m.top.FindNode("tgFoot").translation = [0, y]
  m.top.FindNode("tgBg").height = y + 260
  open = v.started <> true
  panel = m.top.FindNode("tgPanel")
  if open <> panel.visible then
    panel.visible = open
    ' Until it starts, OK is ours; after that the TV's own player gets its keys back
    if m.tgPicker = invalid and not m.top.FindNode("message").visible then
      if open then takeKeys() else m.video.SetFocus(true)
    end if
  end if
  tgPaintNote()
end sub

sub tgPaintNote()
  tg = m.tg
  text = ""
  if tg.note <> "" and tg.noteClock.TotalMilliseconds() < 3500 then text = tg.note
  if tg.room.waiting.Count() > 0 and tg.room.started = true then
    who = tg.room.waiting.Join(" and ")
    if tg.room.waiting.Count() > 2 then who = tg.room.waiting.Count().ToStr() + " people"
    if text <> "" then text = text + "  ·  "
    text = text + "Waiting for " + who + "..."
  end if
  pill = m.top.FindNode("tgNote")
  label = m.top.FindNode("tgNoteText")
  if text = "" then
    pill.visible = false
    return
  end if
  if label.text <> text then
    label.text = text
    w = label.BoundingRect().width
    if w < 50 then w = Len(text) * 16
    m.top.FindNode("tgNoteBg").width = w + 80
    pill.translation = [(1920 - w - 80) / 2, 60]
  end if
  pill.visible = true
end sub

sub tgPickFriend(friends as object)
  here = {}
  for each p in m.tg.room.people
    here[p.uid.ToStr()] = true
  end for
  m.tgRest = []
  names = []
  for each f in friends
    if not here.DoesExist(f.id.ToStr()) then
      m.tgRest.Push(f)
      names.Push(f.name)
    end if
  end for
  if names.Count() = 0 then
    showToast("Everyone you can ask is here", "Anyone else can join with the code")
    return
  end if
  p = m.top.CreateChild("SbPicker")
  paintAccent(p)
  p.kicker = "WATCH TOGETHER"
  p.title = "Who do you want to ask?"
  p.items = names
  p.ObserveField("selected", "tgFriendPicked")
  p.ObserveField("closed", "tgPickerClosed")
  m.tgPicker = p
  p.takeFocus = true
end sub

sub tgFriendPicked()
  f = m.tgRest[m.tgPicker.selected]
  tgPickerClosed()
  if m.tg = invalid or f = invalid then return
  m.tgAsked = f.name
  apiCall("tgAsk", "POST", m.tg.path + "/invite", { me: m.tg.me, id: f.id })
end sub

sub tgPickerClosed()
  if m.tgPicker = invalid then return
  m.top.RemoveChild(m.tgPicker)
  m.tgPicker = invalid
  if m.top.FindNode("tgPanel").visible then takeKeys() else m.video.SetFocus(true)
end sub

' Keys while the panel is up. True: it was ours.
function tgKeyPress(key as string) as boolean
  if m.tg = invalid or not m.top.FindNode("tgPanel").visible then return false
  if key = "OK" or key = "play" then
    tgPress()
    return true
  else if key = "down" then
    apiCall("tgFriends", "GET", "/api/tv/together")
    return true
  end if
  return key <> "back"
end function
