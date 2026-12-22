sub init()
  ' A video stops the music
  if m.global.nowPlaying <> invalid and m.global.nowPlaying.id <> invalid then m.global.musicCmd = { stop: true }
  m.video = m.top.FindNode("video")
  m.video.notificationInterval = 1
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
  m.forced = false
end sub

sub onTakeFocus()
  if m.plan = invalid then requestPlan()
  m.video.SetFocus(true)
end sub
sub onResumed()
end sub

sub onLeaving()
  sendProgress(true)
  m.upTimer.control = "stop"
  m.video.control = "stop"
end sub

sub requestPlan()
  q = m.global.caps
  if m.forced then q = q + "&force=1"
  apiCall("plan", "GET", "/api/tv/play/" + m.top.args.kind + "/" + m.top.args.id + "?" + q)
end sub

sub handleApi(id as string, r as object)
  if id = "plan" then
    if not r.ok then
      showMessage("This can't play right now", errorText(r))
      return
    end if
    m.plan = r.data
    start = 0
    if m.restartAt <> invalid then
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
    ' Captions: Roku shows them by the TV's own caption setting (On, Off, On replay, On mute)
    if m.plan.subtitles <> invalid and m.plan.subtitles.Count() > 0 then
      tracks = []
      for each t in m.plan.subtitles
        tracks.Push({ Language: t.language, TrackName: mediaUrl(t.url), Description: t.label })
      end for
      c.SubtitleTracks = tracks
    end if
    m.subPick = ""
    pref = subsPref()
    if pref <> "" and pref <> "off" and m.plan.subtitles <> invalid then
      for each t in m.plan.subtitles
        if m.subPick = "" and t.language = pref and t.forced <> true then m.subPick = mediaUrl(t.url)
      end for
    end if
    ' Pictures while fast-forwarding and rewinding (made on the server the first time something plays)
    if m.plan.previews <> invalid and m.plan.previews <> "" then
      bifUrl = mediaUrl(m.plan.previews)
      c.HDBifUrl = bifUrl
      c.FHDBifUrl = bifUrl
      c.SDBifUrl = bifUrl
    end if
    m.video.content = c
    ' The choice from the movie or show page; with none, the TV's own caption setting decides
    if m.subPick <> "" then
      m.video.globalCaptionMode = "On"
      m.video.subtitleTrack = m.subPick
    else if pref = "off" then
      m.video.globalCaptionMode = "Off"
    end if
    m.video.control = "play"
    m.video.SetFocus(true)
  end if
end sub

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
  sendProgress(false)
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

' Skip intro / Skip credits while they're on screen, and Up next when the credits start
' (or 20 seconds before the end when SignalBox found no credits)
sub checkMarkers()
  if m.plan = invalid then return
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
    m.video.seek = intro.end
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
  if m.plan.next <> invalid and not m.upShown and (creditsAt >= 0 or d > 120) then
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
    m.top.SetFocus(true)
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
    m.video.seek = dest
  end if
end sub

' Finished (or the credits skipped): mark it watched, then Up next or back
sub endIt()
  m.video.control = "pause"
  key = m.top.args.kind + ":" + m.top.args.id
  if m.top.args.kind <> "extra" and m.top.args.kind <> "yt" then apiCall("done", "POST", "/api/tv/progress", { key: key, pos: duration(), dur: duration() })
  if m.plan.next <> invalid then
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
  if s = "paused" then sendProgress(true)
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
  m.top.FindNode("message").visible = true
  m.top.FindNode("msgTitle").text = title
  m.top.FindNode("msgText").text = text + Chr(10) + Chr(10) + "Press OK to try again, or Back to return."
  m.top.SetFocus(true)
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
  title = "S" + n.season.ToStr() + " · E" + n.number.ToStr() + " · " + n.title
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
  m.top.SetFocus(true)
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
  if auto then m.global.autoChain = m.global.autoChain + 1 else m.global.autoChain = 0
  go("PlayerScreen", { kind: "episode", id: m.plan.next.id.ToStr(), from: -1 }, true)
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
  if m.skipBox.visible then
    if key = "OK" then
      doSkip()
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
    requestPlan()
    m.video.SetFocus(true)
    return true
  end if
  return false
end function
