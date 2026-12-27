sub init()
  ' A video stops the music
  if m.global.nowPlaying <> invalid and m.global.nowPlaying.id <> invalid then m.global.musicCmd = { stop: true }
  m.video = m.top.FindNode("video")
  m.video.notificationInterval = 1
  m.lastTick = -1
  m.tg = invalid ' watching together: together.brs
  m.video.ObserveField("state", "onState")
  m.video.ObserveField("position", "onPosition")
  m.top.FindNode("msgTitle").font = fnt("bold", 44)
  m.top.FindNode("msgText").font = fnt("regular", 30)
  m.top.FindNode("upKicker").font = fnt("mono", 24)
  m.top.FindNode("upTitle").font = fnt("semibold", 34)
  m.top.FindNode("upCount").font = fnt("regular", 26)
  m.top.FindNode("skipText").font = fnt("semibold", 30)
  m.skipBox = m.top.FindNode("skipBox")
  m.skipTo = -1
  m.autoSkipped = false
  m.upShown = false
  m.upTimer = m.top.FindNode("upTimer")
  m.upTimer.ObserveField("fire", "onUpTick")
  m.lastSent = 0
  m.markClock = CreateObject("roTimespan")
  m.markWait = 30
  m.forced = false
  m.pics = invalid
  m.picTimer = m.top.FindNode("picTimer")
  m.picTimer.ObserveField("fire", "onPicTick")
  menuBegin()
  sleepBegin()
end sub

sub onTakeFocus()
  if m.plan = invalid and m.tg = invalid then
    tgBegin()
    if m.tg = invalid then requestPlan()
  end if
  if m.top.FindNode("tgPanel").visible then takeKeys() else m.video.SetFocus(true)
end sub

' The remote's keys come here (onKeyEvent) instead of to the video. It has to be a node next to the video: on a
' Roku, m.top.SetFocus(true) does nothing while something inside m.top has the focus, and the video kept every key.
sub takeKeys()
  m.top.FindNode("keys").SetFocus(true)
end sub

sub onResumed()
end sub

sub onLeaving()
  sleepLeaving()
  sendProgress(true)
  tgLeave()
  m.upTimer.control = "stop"
  m.picTimer.control = "stop"
  m.video.control = "stop"
end sub

sub requestPlan()
  q = m.global.caps
  q = q + menuQuery()
  if m.forced then q = q + "&force=1"
  ' Playing from a playlist or a collection: what's next comes from there
  if orEmpty(m.top.args.list) <> "" then
    q = q + "&list=" + m.top.args.list
    if orEmpty(m.top.args.seed) <> "" then q = q + "&seed=" + m.top.args.seed
  end if
  apiCall("plan", "GET", "/api/tv/play/" + m.top.args.kind + "/" + m.top.args.id + "?" + q)
end sub

sub handleApi(id as string, r as object)
  if tgApi(id, r) then return
  if id = "pics" then
    gotPics(r)
    return
  end if
  if id = "markers" then
    gotMarkers(r)
    return
  end if
  if id = "plan" then
    if not r.ok then
      if m.swap <> invalid then swapFailed(errorText(r)) else showMessage("This can't play right now", errorText(r))
      return
    end if
    swapping = m.swap
    m.swap = invalid
    ' Asked for while it played, and by now it's over, or the sleep timer stopped it
    if swapping <> invalid and (m.video.state = "finished" or m.top.FindNode("sleepBox").visible) then return
    same = swapping <> invalid and swapping.again <> true and m.plan <> invalid and m.plan.url = r.data.url
    m.plan = r.data
    if m.plan.busy = true then showToast("The server is busy", "It's converting for someone else, so this plays as it is")
    m.audioDue = (m.plan.audioSwitch = true)
    m.audioClock = CreateObject("roTimespan")
    if same then return
    start = 0
    if m.tg <> invalid then
      start = tgTarget() ' the others say where
      if swapping <> invalid then tgLand(start)
    else if swapping <> invalid then
      start = m.video.position
      m.restartAt = start
    else if m.restartAt <> invalid then
      start = m.restartAt
    else if m.top.args.from = invalid or m.top.args.from < 0 then
      start = m.plan.resume
    else
      start = m.top.args.from
    end if
    c = CreateObject("roSGNode", "ContentNode")
    c.url = mediaUrl(m.plan.url)
    c.streamFormat = m.plan.streamFormat
    c.PlayStart = start
    if m.plan.title <> invalid then c.title = m.plan.title
    if m.plan.from <> invalid then c.title = c.title + "  ·  " + m.plan.from.title + ", " + m.plan.from.n.ToStr() + " of " + m.plan.from.total.ToStr()
    ' Captions: Roku shows them by the TV's own caption setting (On, Off, On replay, On mute)
    ' Picture subtitles are drawn here instead, so then Roku gets no text ones to draw over them
    pickPictures()
    if m.pics = invalid and m.plan.subtitles <> invalid and m.plan.subtitles.Count() > 0 then
      tracks = []
      for each t in m.plan.subtitles
        tracks.Push({ Language: t.language, TrackName: subAddress(t), Description: t.label })
      end for
      c.SubtitleTracks = tracks
    end if
    m.textIn = c.SubtitleTracks <> invalid and c.SubtitleTracks.Count() > 0
    m.video.suppressCaptions = false
    m.subPick = ""
    pref = subsPref()
    if m.textIn and pref <> "off" then
      for each t in m.plan.subtitles
        if t.url = m.subUrl then m.subPick = subAddress(t)
      end for
      for each t in m.plan.subtitles
        if pref <> "" and m.subPick = "" and t.language = pref and t.forced <> true then m.subPick = subAddress(t)
      end for
    end if
    ' Pictures while fast-forwarding and rewinding (made on the server the first time something plays)
    ' Only here, before it plays: setting these on a video that's playing seems to stop it for good on a Roku TV
    if orEmpty(m.plan.previews) <> "" then
      bifUrl = mediaUrl(m.plan.previews)
      c.HDBifUrl = bifUrl
      c.FHDBifUrl = bifUrl
      c.SDBifUrl = bifUrl
    end if
    if m.pics <> invalid then m.video.notificationInterval = 0.2 else m.video.notificationInterval = 1
    if m.tg <> invalid then
      m.video.notificationInterval = 0.2
      m.video.seekMode = "accurate" ' to the picture itself, not the nearest place that's quick to find
    end if
    if swapping <> invalid then m.video.control = "stop"
    m.video.content = c
    ' The choice from the movie or show page; with none, the TV's own caption setting decides
    if m.subPick <> "" then
      m.video.globalCaptionMode = "On"
      m.video.subtitleTrack = m.subPick
    else if pref = "off" then
      m.video.globalCaptionMode = "Off"
    end if
    if m.tg <> invalid then tgLand(start)
    m.video.control = "play"
    if m.slPicker <> invalid then return
    if swapping <> invalid then
      giveKeys()
    else if not m.top.FindNode("tgPanel").visible then
      m.video.SetFocus(true)
    end if
  end if
end sub

' ---------- Picture subtitles (PGS from Blu-rays, VobSub from DVDs) ----------
' The server takes the pictures out of the file, and this lays them over the video at the right moments.

' Picks a picture track when the chosen language has no text one. With no choice made on this TV, the TV's own
' caption setting and language decide, like for text ones.
sub pickPictures()
  dropPics()
  if m.plan.pictures = invalid or m.plan.pictures.Count() = 0 then return
  pref = subsPref()
  if pref = "off" then return
  if m.subUrl <> "" then ' picked while it played
    for each t in m.plan.pictures
      if t.url = m.subUrl then
        startPics(t)
        return
      end if
    end for
    if m.plan.subtitles <> invalid then
      for each t in m.plan.subtitles
        if t.url = m.subUrl then return
      end for
    end if
  end if
  want = pref
  if pref = "" then
    di = CreateObject("roDeviceInfo")
    if di.GetCaptionsMode() <> "On" then return
    if m.plan.subtitles <> invalid and m.plan.subtitles.Count() > 0 then return
    want = LCase(orEmpty(di.GetPreferredCaptionLanguage()))
  else if m.plan.subtitles <> invalid then
    for each t in m.plan.subtitles
      if t.language = want and t.forced <> true then return
    end for
  end if
  found = invalid
  for each t in m.plan.pictures
    if found = invalid and t.language = want and t.forced <> true then found = t
  end for
  if found = invalid and pref = "" then found = m.plan.pictures[0]
  if found <> invalid then startPics(found)
end sub

sub dropPics()
  m.pics = invalid
  m.picTimer.control = "stop"
  clearPics()
end sub

sub startPics(found as object)
  dropPics()
  m.pics = { track: found, cues: [], since: 0, until: -1, size: invalid, box: invalid, dar: 1.7778, askedAt: -100, asked: 0 }
  m.picClock = CreateObject("roTimespan")
  m.video.notificationInterval = 0.2
  m.picTimer.control = "start"
end sub

sub clearPics()
  g = m.top.FindNode("pics")
  g.RemoveChildrenIndex(g.GetChildCount(), 0)
  m.picNow = invalid
  m.picNext = invalid
end sub

sub gotPics(r as object)
  if m.pics = invalid then return
  if not r.ok or r.data = invalid then
    m.pics.askedAt = m.picClock.TotalSeconds() + 10 ' not working right now: try again in a while
    return
  end if
  d = r.data
  if d.size = invalid or d.box = invalid then return
  m.pics.size = d.size
  m.pics.box = d.box
  m.pics.dar = d.dar
  m.pics.since = d.since
  m.pics.until = d.until
  m.pics.cues = d.cues
end sub

sub onPicTick()
  p = m.pics
  if p = invalid then return
  if m.video.state = "stopped" or m.video.state = "finished" or m.video.state = "error" then
    clearPics()
    return
  end if
  t = m.video.position - subShift()
  ' Ask for the next stretch before this one runs out; every few seconds while the server is still reading the file
  edge = p.until
  if p.until < 1000000 then edge = p.until - 60
  every = 3
  if p.asked < 6 then every = 1
  if (t < p.since or t > edge) and m.picClock.TotalSeconds() - p.askedAt >= every then
    p.asked = p.asked + 1
    p.askedAt = m.picClock.TotalSeconds()
    apiCall("pics", "GET", p.track.url + "?at=" + atLeast0(t).ToStr())
  end if
  cur = invalid
  coming = invalid
  for each c in p.cues
    if c.s > t then
      coming = c
      exit for
    end if
    if t < c.e then cur = c
  end for
  if cur = invalid then
    if m.picNow <> invalid then
      m.top.FindNode("pics").RemoveChild(m.picNow.node)
      m.picNow = invalid
    end if
  else if m.picNow = invalid or m.picNow.at <> cur.s then
    if m.picNow <> invalid then m.top.FindNode("pics").RemoveChild(m.picNow.node)
    if m.picNext <> invalid and m.picNext.at = cur.s then
      m.picNow = m.picNext
      m.picNext = invalid
    else
      m.picNow = drawPics(cur)
    end if
    m.picNow.node.opacity = 1
  end if
  ' The next one loads out of sight, so it's there on time
  if coming <> invalid and coming.s - t < 20 and (m.picNext = invalid or m.picNext.at <> coming.s) then
    if m.picNext <> invalid then m.top.FindNode("pics").RemoveChild(m.picNext.node)
    m.picNext = drawPics(coming)
  end if
end sub

' The pictures of one subtitle, placed where the disc had them: over the video itself, not the black bars
function drawPics(c as object) as object
  p = m.pics
  vw = 1920.0
  vh = vw / p.dar
  if vh > 1080 then
    vh = 1080.0
    vw = vh * p.dar
  end if
  x0 = (1920 - vw) / 2 + p.box[0] * vw
  y0 = (1080 - vh) / 2 + p.box[1] * vh
  sx = vw * p.box[2] / p.size.w
  sy = vh * p.box[3] / p.size.h
  g = m.top.FindNode("pics").CreateChild("Group")
  g.opacity = 0
  ' Another size: they grow or shrink from the middle of the screen's width and the lowest line
  k = m.picScale
  low = 0.0
  for each i in c.pics
    if y0 + (i[1] + i[3]) * sy > low then low = y0 + (i[1] + i[3]) * sy
  end for
  for each i in c.pics
    one = g.CreateChild("Poster")
    one.width = i[2] * sx * k
    one.height = i[3] * sy * k
    top = low - (low - (y0 + i[1] * sy)) * k
    if top + one.height > 1060 then top = 1060 - one.height
    if top < 0 then top = 0
    one.translation = [960 - (960 - (x0 + i[0] * sx)) * k, top]
    one.uri = mediaUrl(p.track.base + i[4])
  end for
  return { at: c.s, node: g }
end function

function atLeast0(t as float) as integer
  if t < 0 then return 0
  return Int(t)
end function

function duration() as float
  if m.plan <> invalid and m.plan.duration <> invalid and m.plan.duration > 0 then return m.plan.duration
  return m.video.duration
end function

sub sendProgress(force = false as boolean)
  if m.plan = invalid or m.top.args.kind = "extra" or m.top.args.kind = "yt" then return ' trailers and extras keep no place
  at = m.video.position
  if at <= 0 or duration() <= 0 then return
  now = CreateObject("roDateTime").AsSeconds()
  if not force and now - m.lastSent < 10 then return
  m.lastSent = now
  mode = "direct"
  if m.plan.mode = "hls" then mode = "full"
  key = m.top.args.kind + ":" + m.top.args.id
  apiCall("progress" + now.ToStr(), "POST", "/api/tv/progress", { key: key, pos: at, dur: duration(), mode: mode, paused: m.video.state = "paused" })
end sub

sub onPosition()
  if m.tg <> invalid then
    tgOnPosition()
    if m.tg.landing or m.tg.room = invalid or not tgDue() then return
  end if
  ' With picture subtitles on, or watching together, the position comes several times a second; once a second is enough for the rest
  if m.video.notificationInterval < 1 and Int(m.video.position) = m.lastTick then return
  m.lastTick = Int(m.video.position)
  sendProgress(false)
  audioTick()
  checkMarkers()
end sub

function prefs() as object
  p = { skipIntro: "button", skipCredits: "button", autoplay: true, askAfter: 3 }
  if m.plan <> invalid and m.plan.prefs <> invalid then
    for each k in m.plan.prefs
      p[k] = m.plan.prefs[k]
    end for
  end if
  return p
end function

' The server may still have been looking for this one's intro and credits when it started: ask again now and then
sub askMarkers()
  if m.markWait = 0 or m.markClock.TotalSeconds() < m.markWait then return
  if m.plan.markers <> invalid and m.plan.markers.old <> true then return
  if m.top.args.kind <> "episode" and m.top.args.kind <> "movie" then return
  m.markClock.Mark()
  if m.markWait < 240 then m.markWait = m.markWait * 2
  apiCall("markers", "GET", "/api/tv/markers/" + m.top.args.kind + "/" + m.top.args.id)
end sub

sub gotMarkers(r as object)
  if r.status = 404 or (r.ok and r.data.on <> true) then m.markWait = 0 ' an older server, or turned off in Settings
  if m.plan <> invalid and r.ok and r.data.markers <> invalid then m.plan.markers = r.data.markers
end sub

' Skip intro / Skip credits while they're on screen, and Up next when the credits start
' (or 20 seconds before the end when SignalBox found no credits)
sub checkMarkers()
  if m.plan = invalid or m.slPicker <> invalid then return
  askMarkers()
  t = m.video.position
  d = duration()
  pf = prefs()
  mk = m.plan.markers
  intro = invalid
  creditsAt = -1
  if mk <> invalid then
    if mk.intro <> invalid and pf.skipIntro <> "off" and t >= mk.intro.start and t < mk.intro.end - 1 then intro = mk.intro
    if mk.credits <> invalid then creditsAt = mk.credits.start
  end if
  if intro <> invalid and pf.skipIntro = "auto" and not m.autoSkipped then
    m.autoSkipped = true
    seekVideo(intro.end)
    showToast("Skipped the intro", "")
    return
  end if
  credits = m.plan.next = invalid and creditsAt >= 0 and pf.skipCredits <> "off" and t >= creditsAt and t < d - 3
  if credits and pf.skipCredits = "auto" and not m.autoSkipped then
    m.autoSkipped = true
    endIt()
    return
  end if
  m.skipTo = -1
  if intro <> invalid then
    m.skipTo = intro.end
    m.top.FindNode("skipText").text = "Skip intro"
  else if credits then
    m.skipTo = d
    m.top.FindNode("skipText").text = "Skip credits"
  end if
  showSkip(m.skipTo >= 0)
  if m.plan.next <> invalid and not m.upShown and m.global.sleepEnd <> true and (creditsAt >= 0 or d > 120) then
    at = d - 20
    if creditsAt >= 0 then at = creditsAt
    if t >= at and t < d - 1 then
      m.upShown = true
      startUpNext(false)
    end if
  end if
end sub

' While the Skip button shows, OK goes to it; any other key gives the player back its keys
sub showSkip(on as boolean)
  if on = m.skipBox.visible then return
  m.skipBox.visible = on
  if on and not m.top.FindNode("upNext").visible then
    takeKeys()
  else if not on and not m.top.FindNode("upNext").visible and not m.top.FindNode("message").visible then
    m.video.SetFocus(true)
  end if
end sub

sub doSkip()
  dest = m.skipTo
  showSkip(false)
  m.skipTo = -1
  if dest < 0 then return
  if m.plan.next = invalid and dest >= duration() - 1 then
    endIt()
  else
    seekVideo(dest)
  end if
end sub

' Finished (or the credits skipped): mark it watched, then Up next or back
sub endIt()
  if m.tg <> invalid then m.tg.want = "pause"
  m.video.control = "pause"
  key = m.top.args.kind + ":" + m.top.args.id
  if m.top.args.kind <> "extra" and m.top.args.kind <> "yt" then apiCall("done", "POST", "/api/tv/progress", { key: key, pos: duration(), dur: duration() })
  closeSleep()
  if m.global.sleepEnd = true then
    sleepStop(true)
  else if m.plan.next <> invalid then
    startUpNext(true)
  else
    go("back")
  end if
end sub

sub onState()
  s = m.video.state
  ' Started from a deep link: Roku counts the launch as done once the video plays
  if s = "playing" and m.global.launched <> true then
    m.global.launched = true
    if m.global.splash <> true then m.top.signalBeacon("AppLaunchComplete")
  end if
  if s = "paused" and (m.tg = invalid or m.tg.want <> "pause") then sendProgress(true)
  tgOnState(s)
  if s = "playing" and m.top.FindNode("sleepBox").visible then sleepAwake()
  if s = "finished" then
    endIt()
  else if s = "error" then
    if m.plan <> invalid and m.plan.mode = "direct" and not m.forced then
      ' The TV said it could play the file and then couldn't: let SignalBox convert it instead
      m.forced = true
      m.restartAt = m.video.position
      m.plan = invalid
      showToast("Switching to converted playback", "This TV couldn't play the file as it is")
      requestPlan()
    else
      why = ""
      if m.plan <> invalid and m.plan.why <> invalid then why = m.plan.why.Join(". ")
      showMessage("This video stopped", m.video.errorMsg + Chr(10) + why)
    end if
  end if
end sub

sub showMessage(title as string, text as string)
  closeSleep()
  if m.restartAt <> invalid and m.lastTick > m.restartAt then m.restartAt = m.lastTick ' OK goes on from here
  m.top.FindNode("message").visible = true
  m.top.FindNode("msgTitle").text = title
  m.top.FindNode("msgText").text = text + Chr(10) + Chr(10) + "Press OK to try again, or Back to return."
  takeKeys()
end sub

sub startUpNext(atEnd as boolean)
  n = m.plan.next
  pf = prefs()
  m.atEnd = atEnd
  m.upTimer.control = "stop"
  showSkip(false)
  ' Several in a row with no button pressed: ask first, and only once this one has ended
  m.asking = pf.askAfter > 0 and m.global.autoChain >= pf.askAfter
  if m.asking and not atEnd then return
  if orEmpty(n.label) <> "" then
    title = n.label
  else
    title = "S" + n.season.ToStr() + " · E" + n.number.ToStr() + " · " + n.title
  end if
  still = m.top.FindNode("upStill")
  if n.still <> invalid and n.still <> "" then still.uri = mediaUrl(n.still) else still.uri = "pkg:/images/poster_blank.png"
  m.top.FindNode("upBar").width = 0
  if m.asking then
    m.top.FindNode("upKicker").text = "ARE YOU STILL WATCHING?"
    m.top.FindNode("upTitle").text = title
    m.top.FindNode("upCount").text = "OK to keep watching · Back to stop"
    m.upLeft = -1
  else if pf.autoplay then
    m.upLeft = 10
    if not atEnd then
      m.upLeft = Int(duration() - m.video.position)
      if m.upLeft > 15 then m.upLeft = 15
      if m.upLeft < 5 then m.upLeft = 5
    else
      m.upLeft = 5
    end if
    m.upTotal = m.upLeft
    m.top.FindNode("upKicker").text = "UP NEXT"
    m.top.FindNode("upTitle").text = title
    paintCount()
    m.upTimer.control = "start"
  else
    m.upLeft = -1
    m.top.FindNode("upKicker").text = "UP NEXT"
    m.top.FindNode("upTitle").text = title
    m.top.FindNode("upCount").text = "OK to play now · Back to keep watching"
  end if
  m.top.FindNode("upNext").visible = true
  takeKeys()
end sub

sub paintCount()
  m.top.FindNode("upCount").text = "Starts in " + m.upLeft.ToStr() + " · OK to play now"
  if m.upTotal > 0 then m.top.FindNode("upBar").width = Int(300 * (m.upTotal - m.upLeft) / m.upTotal)
end sub

sub onUpTick()
  m.upLeft = m.upLeft - 1
  if m.upLeft < 0 then m.upLeft = 0
  paintCount()
  if m.upLeft <= 0 then playNext(true)
end sub

sub playNext(auto = false as boolean)
  m.upTimer.control = "stop"
  m.onward = true
  if auto then m.global.autoChain = m.global.autoChain + 1 else m.global.autoChain = 0
  n = m.plan.next
  if m.tg <> invalid then ' it opens for everyone
    kind = "episode"
    if n.kind <> invalid then kind = n.kind
    tgAct({ act: "next", from: tgKey(), kind: kind, id: n.id })
    return
  end if
  args = { kind: "episode", id: n.id.ToStr(), from: -1 }
  if n.kind <> invalid then args.kind = n.kind
  if m.plan.from <> invalid then
    args.list = m.top.args.list
    args.seed = m.top.args.seed
  end if
  go("PlayerScreen", args, true)
end sub

sub closeUpNext()
  m.upTimer.control = "stop"
  m.top.FindNode("upNext").visible = false
  if m.atEnd then
    go("back")
  else
    m.video.SetFocus(true)
  end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  m.global.autoChain = 0 ' someone's there
  if tgKeyPress(key) then return true
  if m.top.FindNode("sleepBox").visible then return sleepKeyPress(key)
  if m.top.FindNode("upNext").visible then
    if key = "OK" or key = "play" then
      playNext(false)
      return true
    end if
    if key = "back" then
      closeUpNext()
      return true
    end if
    return true
  end if
  if key = "down" and m.plan <> invalid and not m.top.FindNode("message").visible then
    m.mnAt = invalid
    openMenu()
    return true
  end if
  if m.skipBox.visible then
    if key = "OK" then
      doSkip()
      return true
    end if
    if key = "play" and m.tg = invalid then
      if m.video.state = "paused" then m.video.control = "resume" else m.video.control = "pause"
      return true
    end if
    ' Any other key: the player takes it from here (the Skip button stays up until the intro ends)
    m.video.SetFocus(true)
    return false
  end if
  ' Try again from the error box (say, a download that's still being moved into the library)
  msg = m.top.FindNode("message")
  if msg.visible and key = "OK" then
    msg.visible = false
    m.plan = invalid
    if m.tg <> invalid and m.tg.room = invalid then tgJoin() else requestPlan()
    m.video.SetFocus(true)
    return true
  end if
  return false
end function
