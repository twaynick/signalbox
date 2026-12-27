' Sleep timer for movies and shows. Part of PlayerScreen.
'
' m.global.sleepAt: the second it stops (0 = off). It carries on into the next episode.
' m.global.sleepEnd: stop after the one that's playing.

sub sleepBegin()
  m.top.FindNode("sleepKicker").font = fnt("mono", 24)
  m.top.FindNode("sleepTitle").font = fnt("semibold", 36)
  m.top.FindNode("sleepHelp").font = fnt("regular", 26)
  m.slPicker = invalid
  m.slEnded = false
  m.slWarned = false
  m.onward = false ' leaving for the next episode, so "after this episode" goes along
  if sleepLeft() < -60 then m.global.sleepAt = 0 ' ran out while nothing was playing
  t = m.top.FindNode("sleepTimer")
  t.ObserveField("fire", "onSleepTick")
  t.control = "start"
end sub

sub sleepLeaving()
  m.top.FindNode("sleepTimer").control = "stop"
  if not m.onward then
    m.global.sleepEnd = false
    m.global.audioLang = ""
  end if
end sub

' "episode" or "movie"; a trailer has no "after this one"
function sleepKind() as string
  if m.top.args.kind = "episode" or m.top.args.kind = "movie" then return m.top.args.kind
  return ""
end function

' On its credits, or in the last 20 seconds when SignalBox found none
function nearEnd() as boolean
  d = duration()
  if m.plan = invalid or d <= 0 then return false
  at = d - 20
  if m.plan.markers <> invalid and m.plan.markers.credits <> invalid then at = m.plan.markers.credits.start
  return m.video.position >= at
end function

' ---------- Picking a time (from the settings: playmenu.brs) ----------

sub openSleep()
  m.slPicks = []
  names = []
  title = "When should it stop?"
  if m.global.sleepAt > 0 then
    title = "Stops in " + minutesWord(sleepMinutes())
    names.Push("15 more minutes")
    m.slPicks.Push({ more: 15 })
  end if
  if m.global.sleepEnd = true and sleepKind() <> "" then title = "Stops after this " + sleepKind()
  if m.global.sleepAt > 0 or m.global.sleepEnd = true then
    names.Push("Turn it off")
    m.slPicks.Push({ off: true })
  end if
  for each n in [15, 30, 45, 60, 90]
    names.Push(n.ToStr() + " minutes")
    m.slPicks.Push({ min: n })
  end for
  if sleepKind() <> "" then
    names.Push("After this " + sleepKind())
    m.slPicks.Push({ last: true })
  end if
  back = "closeSleep"
  if m.slPicker <> invalid then back = "openMenu" ' from the settings
  openList("SLEEP TIMER", title, names, 0, "onSleepPicked", back)
end sub

sub onSleepPicked()
  if m.slPicker = invalid then return
  x = m.slPicks[m.slPicker.selected]
  closeSleep()
  if x = invalid then return
  m.slWarned = false
  at = 0
  if x.min <> invalid then at = sleepNow() + x.min * 60
  if x.more <> invalid and m.global.sleepAt > 0 then at = m.global.sleepAt + x.more * 60
  m.global.sleepAt = at
  m.global.sleepEnd = (x.last = true)
  if at > 0 then
    showToast("Sleep timer", "Stops in " + minutesWord(sleepMinutes()))
  else if x.last = true then
    showToast("Sleep timer", "Stops after this " + sleepKind())
  else
    showToast("Sleep timer is off")
  end if
end sub

sub closeSleep()
  if m.slPicker = invalid then return
  m.top.RemoveChild(m.slPicker)
  m.slPicker = invalid
  giveKeys()
end sub

' The remote goes to whatever is on screen, or else to the video
sub giveKeys()
  if m.skipBox.visible or m.top.FindNode("upNext").visible or m.top.FindNode("message").visible or m.top.FindNode("sleepBox").visible then
    takeKeys()
  else
    m.video.SetFocus(true)
  end if
end sub

' ---------- Time's up ----------

sub onSleepTick()
  if m.global.sleepAt = 0 then return
  remain = sleepLeft()
  if remain > 60 then return
  s = m.video.state
  counting = m.top.FindNode("upNext").visible and m.upLeft >= 0
  if remain > 0 then
    if not m.slWarned and (s = "playing" or counting) then
      m.slWarned = true
      showToast("Stopping in a minute", "The sleep timer is under Settings (press down)")
    end if
  else if counting then
    sleepStop(m.atEnd)
  else if s = "playing" then
    sleepStop(false)
  else if remain < -60 or s = "finished" or (s = "paused" and not sleepHeld()) then
    m.global.sleepAt = 0 ' it ran out while they had it paused
  end if
end sub

' Paused only because it waits for the others
function sleepHeld() as boolean
  if m.tg = invalid or m.tg.room = invalid then return false
  return m.tg.room.paused <> true
end function

sub sleepStop(ended as boolean)
  m.global.sleepAt = 0
  m.global.sleepEnd = false
  m.slEnded = ended
  m.upTimer.control = "stop"
  m.top.FindNode("upNext").visible = false
  m.upShown = true ' not over this box; it comes back when they keep watching
  m.skipBox.visible = false
  closeSleep()
  tgLeave() ' the others carry on
  if not ended then m.video.control = "pause"
  if ended then
    m.top.FindNode("sleepTitle").text = "Stopped after this " + sleepKind()
    if m.plan.next <> invalid then
      m.top.FindNode("sleepHelp").text = "OK plays the next one · Back to leave"
    else
      m.top.FindNode("sleepHelp").text = "Press Back to leave"
    end if
  else
    m.top.FindNode("sleepTitle").text = "Paused at " + clockText(m.video.position)
    m.top.FindNode("sleepHelp").text = "OK to keep watching · Back to leave"
  end if
  ' It stays here: on the page behind this, a trailer would start
  m.top.FindNode("sleepBox").visible = true
  takeKeys()
end sub

sub sleepAwake()
  m.upShown = false
  m.top.FindNode("sleepBox").visible = false
  m.video.SetFocus(true)
end sub

function sleepKeyPress(key as string) as boolean
  if key = "back" then return false
  if key = "OK" or key = "play" then
    if not m.slEnded then
      sleepAwake()
      m.video.control = "resume"
    else if m.plan.next <> invalid then
      playNext(false)
    end if
  end if
  return true
end function
