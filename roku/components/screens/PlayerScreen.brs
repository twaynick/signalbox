sub init()
  m.video = m.top.FindNode("video")
  m.video.notificationInterval = 5
  m.video.ObserveField("state", "onState")
  m.video.ObserveField("position", "onPosition")
  m.top.FindNode("msgTitle").font = fnt("bold", 44)
  m.top.FindNode("msgText").font = fnt("regular", 30)
  m.top.FindNode("upKicker").font = fnt("mono", 24)
  m.top.FindNode("upTitle").font = fnt("semibold", 34)
  m.top.FindNode("upCount").font = fnt("regular", 26)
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
  if m.plan = invalid then return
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
end sub

sub onState()
  s = m.video.state
  ' Started from a deep link: Roku counts the launch as done once the video plays
  if s = "playing" and m.global.launched <> true then
    m.global.launched = true
    m.top.signalBeacon("AppLaunchComplete")
  end if
  if s = "paused" then sendProgress(true)
  if s = "finished" then
    key = m.top.args.kind + ":" + m.top.args.id
    apiCall("done", "POST", "/api/tv/progress", { key: key, pos: duration(), dur: duration() })
    if m.plan.next <> invalid then
      startUpNext()
    else
      go("back")
    end if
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

sub startUpNext()
  n = m.plan.next
  m.upLeft = 10
  m.top.FindNode("upTitle").text = "S" + n.season.ToStr() + " · E" + n.number.ToStr() + " · " + n.title
  m.top.FindNode("upCount").text = "Starts in 10 · OK to play now"
  m.top.FindNode("upNext").visible = true
  m.upTimer.control = "start"
  m.top.SetFocus(true)
end sub

sub onUpTick()
  m.upLeft = m.upLeft - 1
  m.top.FindNode("upCount").text = "Starts in " + m.upLeft.ToStr() + " · OK to play now"
  if m.upLeft <= 0 then playNext()
end sub

sub playNext()
  m.upTimer.control = "stop"
  go("PlayerScreen", { kind: "episode", id: m.plan.next.id.ToStr(), from: -1 }, true)
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if m.top.FindNode("upNext").visible and key = "OK" then
    playNext()
    return true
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
