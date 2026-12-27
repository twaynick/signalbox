' The settings that open while something plays: quality, audio, subtitles and the sleep timer. Part of PlayerScreen.
'
' Down opens it. So does the Settings button on Roku's own pause screen, because Roku doesn't say whether its
' player always passes Down on to the app.
' The quality ("quality"), the subtitle size ("subsize") and language ("subs") are kept on this TV, the subtitle
' timing ("subshift") for each title, and the audio language until they leave the player.

sub menuBegin()
  m.swap = invalid ' on the way to another quality, track or timing: what to put back if it doesn't work
  m.audioPick = invalid ' the track they picked in this one
  m.audioDue = false ' the TV still has to switch to it
  m.ownTracks = true ' let the TV switch audio tracks itself, until that turns out not to work
  m.subUrl = "" ' the subtitles they picked in this one: a track's address, or "off"
  m.textIn = false ' Roku's player has the text subtitles
  m.video.playbackActionButtons = [{ text: "Settings" }]
  m.video.ObserveField("playbackActionButtonSelected", "onPauseButton")
  sizeSubs()
end sub

sub onPauseButton()
  if m.video.playbackActionButtonSelected < 0 then return
  m.video.playbackActionButtonSelected = -1 ' so the next press counts as a change
  if m.plan <> invalid and m.slPicker = invalid then openMenu()
end sub

' What's added to the question of how to play this
function menuQuery() as string
  q = ""
  if m.ownTracks then q = q + "&tracks=1"
  if regGet("quality") <> "" then q = q + "&height=" + regGet("quality")
  if m.audioPick <> invalid then
    q = q + "&audio=" + m.audioPick.ToStr()
  else if m.global.audioLang <> "" then
    q = q + "&alang=" + m.global.audioLang
  end if
  return q
end function

' A list over the video. picked is called with a line chosen; Back goes to `back`, or closes it.
sub openList(kicker as string, title as string, items as object, current as integer, picked as string, back = "closeSleep" as string)
  if m.slPicker <> invalid then m.top.RemoveChild(m.slPicker)
  p = m.top.CreateChild("SbPicker")
  paintAccent(p)
  p.kicker = kicker
  p.title = title
  p.items = items
  p.current = current
  p.ObserveField("selected", picked)
  p.ObserveField("closed", back)
  m.slPicker = p
  p.takeFocus = true
end sub

sub openMenu()
  names = []
  m.mnPicks = []
  if m.plan.qualities <> invalid and m.plan.qualities.Count() > 1 then
    now = m.plan.qualities[0].label
    for each x in m.plan.qualities
      if x.height = m.plan.quality then now = x.label
    end for
    names.Push({ title: "Quality", value: now })
    m.mnPicks.Push("quality")
  end if
  if m.plan.audioTracks <> invalid and m.plan.audioTracks.Count() > 1 then
    names.Push({ title: "Audio", value: m.plan.audioTracks[audioNow()].label })
    m.mnPicks.Push("audio")
  end if
  if subTracks().Count() > 0 then
    names.Push({ title: "Subtitles", value: subsNow() })
    m.mnPicks.Push("subs")
    if subsNow() <> "Off" then
      names.Push({ title: "Subtitle timing", value: shiftWord(subShift()) })
      m.mnPicks.Push("shift")
      names.Push({ title: "Subtitle size", value: sizeWord() })
      m.mnPicks.Push("size")
    end if
  end if
  if names.Count() = 0 then ' a trailer from YouTube, or an older server
    openSleep()
    return
  end if
  zz = "Off"
  if m.global.sleepAt > 0 then zz = minutesWord(sleepMinutes())
  if m.global.sleepEnd = true and sleepKind() <> "" then zz = "After this " + sleepKind()
  names.Push({ title: "Sleep timer", value: zz })
  m.mnPicks.Push("sleep")
  at = 0
  for i = 0 to m.mnPicks.Count() - 1
    if m.mnPicks[i] = m.mnAt then at = i
  end for
  kicker = "WHILE IT PLAYS"
  if orEmpty(m.plan.now) <> "" then kicker = UCase(m.plan.now)
  openList(kicker, "Settings", names, at, "onMenuPicked")
end sub

sub onMenuPicked()
  if m.slPicker = invalid then return
  pick = m.mnPicks[m.slPicker.selected]
  if pick = invalid then return
  m.mnAt = pick ' Back from its list comes back to this line
  if pick = "quality" then openQuality()
  if pick = "audio" then openAudio()
  if pick = "subs" then openSubs()
  if pick = "shift" then openShift()
  if pick = "size" then openSize()
  if pick = "sleep" then openSleep()
end sub

' ---------- Playing it again from the same place, another way ----------

sub swapTo(undo as object)
  m.swap = undo
  requestPlan()
end sub

' The answer to that. The old one plays on until it's here.
function swapFailed(why as string) as boolean
  undo = m.swap
  m.swap = invalid
  if undo.quality <> invalid then regSet("quality", undo.quality)
  if undo.DoesExist("audio") then m.audioPick = undo.audio
  if undo.lang <> invalid then m.global.audioLang = undo.lang
  showToast("Couldn't change it", why)
  return true
end function

' ---------- Quality ----------

sub openQuality()
  names = []
  at = 0
  for i = 0 to m.plan.qualities.Count() - 1
    x = m.plan.qualities[i]
    v = ""
    if x.height = m.plan.quality then
      v = "Now"
      at = i
    end if
    names.Push({ title: x.label, value: v })
  end for
  openList("QUALITY", "A lower one needs less Wi-Fi", names, at, "onQualityPicked", "openMenu")
end sub

sub onQualityPicked()
  if m.slPicker = invalid then return
  x = m.plan.qualities[m.slPicker.selected]
  closeSleep()
  if x = invalid then return
  was = regGet("quality")
  want = ""
  if x.height > 0 then want = x.height.ToStr()
  regSet("quality", want)
  if x.height <> m.plan.quality then swapTo({ quality: was })
end sub

' ---------- Audio ----------

' Roku's own names for the audio tracks, when they're surely the same ones in the same order. Otherwise invalid.
function rokuTracks() as dynamic
  if m.plan.mode <> "direct" then return invalid
  a = m.video.availableAudioTracks
  if a = invalid or a.Count() <> m.plan.audioTracks.Count() then return invalid
  for i = 0 to a.Count() - 1
    if orEmpty(a[i].Track) = "" then return invalid
    x = LCase(Left(orEmpty(a[i].Language), 2))
    y = LCase(Left(orEmpty(m.plan.audioTracks[i].language), 2))
    if x <> "" and y <> "" and x <> "un" and y <> "un" and x <> y then return invalid
  end for
  return a
end function

' Which of plan.audioTracks is playing. The * menu of the TV can change it too.
function audioNow() as integer
  a = rokuTracks()
  if a <> invalid then
    for i = 0 to a.Count() - 1
      if a[i].Track = m.video.currentAudioTrack then return i
    end for
  end if
  for i = 0 to m.plan.audioTracks.Count() - 1
    if m.plan.audioTracks[i].n = m.plan.audio then return i
  end for
  return 0
end function

sub openAudio()
  names = []
  at = audioNow()
  for i = 0 to m.plan.audioTracks.Count() - 1
    v = ""
    if i = at then v = "Now"
    names.Push({ title: m.plan.audioTracks[i].label, value: v })
  end for
  openList("AUDIO", "Which one do you want to hear?", names, at, "onAudioPicked", "openMenu")
end sub

sub onAudioPicked()
  if m.slPicker = invalid then return
  i = m.slPicker.selected
  x = m.plan.audioTracks[i]
  closeSleep()
  if x = invalid or i = audioNow() then return
  undo = { audio: m.audioPick, lang: m.global.audioLang }
  m.audioPick = x.n
  m.global.audioLang = orEmpty(x.language)
  swapTo(undo)
end sub

' It plays as it is, so the TV changes the track. When it can't, the server sends only the one they want.
sub audioTick()
  if not m.audioDue or m.video.state <> "playing" or m.swap <> invalid then return
  a = rokuTracks()
  if a <> invalid then
    m.audioDue = false
    pick = audioIndex()
    if a[pick].Track <> m.video.currentAudioTrack then m.video.audioTrack = a[pick].Track
  else if m.audioClock.TotalSeconds() > 4 then
    m.audioDue = false
    if m.plan.audioTracks.Count() < 2 or m.plan.audioTracks[audioIndex()].default = true then return
    m.ownTracks = false
    swapTo({})
  end if
end sub

function audioIndex() as integer
  for i = 0 to m.plan.audioTracks.Count() - 1
    if m.plan.audioTracks[i].n = m.plan.audio then return i
  end for
  return 0
end function

' ---------- Subtitles ----------

' Text ones first, then the picture ones
function subTracks() as object
  out = []
  if m.plan.subtitles <> invalid then out.Append(m.plan.subtitles)
  if m.plan.pictures <> invalid then out.Append(m.plan.pictures)
  return out
end function

' The address of a text track, with the timing they set
function subAddress(t as object) as string
  s = subShift()
  if s = 0 then return mediaUrl(t.url)
  return mediaUrl(t.url + "?shift=" + s.ToStr())
end function

' The track on screen, or invalid. The * menu of the TV can change it too.
function subOn() as dynamic
  if m.pics <> invalid then return m.pics.track
  if not m.textIn or m.video.globalCaptionMode <> "On" then return invalid
  now = orEmpty(m.video.currentSubtitleTrack)
  if now = "" then now = m.subPick
  for each t in m.plan.subtitles
    if now <> "" and Instr(1, now, t.url) > 0 then return t
  end for
  return invalid
end function

function subsNow() as string
  t = subOn()
  if t = invalid then return "Off"
  return t.label
end function

sub openSubs()
  on = subOn()
  v = ""
  if on = invalid then v = "Now"
  names = [{ title: "Off", value: v }]
  at = 0
  for each t in subTracks()
    v = ""
    if on <> invalid and on.url = t.url then
      v = "Now"
      at = names.Count()
    end if
    names.Push({ title: t.label, value: v })
  end for
  openList("SUBTITLES", "Which ones do you want?", names, at, "onSubsPicked", "openMenu")
end sub

sub onSubsPicked()
  if m.slPicker = invalid then return
  i = m.slPicker.selected
  tracks = subTracks()
  closeSleep()
  if i < 1 or i > tracks.Count() then
    regSet("subs", "off")
    m.subUrl = "off"
    dropPics()
    m.video.globalCaptionMode = "Off"
    return
  end if
  t = tracks[i - 1]
  if orEmpty(t.language) <> "" then regSet("subs", t.language)
  m.subUrl = t.url
  if t.base <> invalid then ' pictures: drawn here, so Roku's own go away
    m.video.suppressCaptions = true
    startPics(t)
  else
    dropPics()
    if m.textIn then
      m.subPick = subAddress(t)
      m.video.suppressCaptions = false
      m.video.globalCaptionMode = "On"
      m.video.subtitleTrack = m.subPick
    else
      playAgain() ' Roku only takes text subtitles before it starts
    end if
  end if
end sub

' The same stream again, from where it is
sub playAgain()
  m.swap = { again: true }
  requestPlan()
end sub

' ---------- Subtitle timing ----------

' Seconds later than the file says, for this title. The last 40 titles are kept.
function subShift() as float
  if m.shift <> invalid then return m.shift
  m.shift = 0.0
  for each x in shifts()
    if x.id = shiftKey() then m.shift = x.s
  end for
  return m.shift
end function

function shiftKey() as string
  return m.top.args.kind + ":" + m.top.args.id
end function

function shifts() as object
  if regGet("subshift") = "" then return []
  kept = ParseJson(regGet("subshift"))
  if GetInterface(kept, "ifArray") = invalid then return []
  return kept
end function

function shiftWord(s as float) as string
  if s = 0 then return "As they are"
  n = Abs(s)
  text = n.ToStr() + " seconds "
  if n = 1 then text = "1 second "
  if s > 0 then return text + "later"
  return text + "earlier"
end function

sub openShift()
  names = []
  m.mnShifts = []
  at = 0
  for i = -24 to 24
    s = i / 2.0
    if s = subShift() then at = names.Count()
    v = ""
    if s = subShift() then v = "Now"
    names.Push({ title: shiftWord(s), value: v })
    m.mnShifts.Push(s)
  end for
  openList("SUBTITLE TIMING", "Early or late? Move them", names, at, "onShiftPicked", "openMenu")
end sub

sub onShiftPicked()
  if m.slPicker = invalid then return
  s = m.mnShifts[m.slPicker.selected]
  closeSleep()
  if s = invalid or s = subShift() then return
  kept = []
  if s <> 0 then kept.Push({ id: shiftKey(), s: s })
  for each x in shifts()
    if x.id <> shiftKey() and kept.Count() < 40 then kept.Push(x)
  end for
  regSet("subshift", FormatJson(kept))
  t = subOn()
  m.shift = s
  if m.pics <> invalid then
    clearPics()
  else if t <> invalid then
    m.subUrl = t.url
    playAgain()
  end if
end sub

' ---------- Subtitle size ----------

function sizeWord() as string
  w = { small: "Small", large: "Large" }[regGet("subsize")]
  if w = invalid then return "Normal"
  return w
end function

' With Normal, text ones look the way the TV's own caption settings say
sub sizeSubs()
  m.picScale = 1.0
  if sizeWord() = "Small" then m.picScale = 0.75
  if sizeWord() = "Large" then m.picScale = 1.35
  if sizeWord() <> "Normal" then
    m.video.captionStyle = { "Text/Size": sizeWord() }
  else if m.styled = true then
    m.video.captionStyle = { "Text/Size": "Default" }
  end if
  m.styled = sizeWord() <> "Normal"
end sub

sub openSize()
  names = []
  at = 1
  all = ["Small", "Normal", "Large"]
  for i = 0 to 2
    v = ""
    if all[i] = sizeWord() then
      v = "Now"
      at = i
    end if
    names.Push({ title: all[i], value: v })
  end for
  openList("SUBTITLE SIZE", "How big should they be?", names, at, "onSizePicked", "openMenu")
end sub

sub onSizePicked()
  if m.slPicker = invalid then return
  id = ["small", "", "large"][m.slPicker.selected]
  closeSleep()
  if id = invalid then return
  regSet("subsize", id)
  sizeSubs()
  clearPics()
end sub
