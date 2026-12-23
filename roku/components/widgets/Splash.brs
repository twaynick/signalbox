sub init()
  m.top.id = "splash"
  m.box = m.top.FindNode("box")
  m.box2 = m.top.FindNode("box2")
  m.unlit = m.top.FindNode("unlit")
  m.boxed = m.top.FindNode("boxed")
  m.wave = m.top.FindNode("wave")
  m.beat = m.top.FindNode("beat")
  m.fade = m.top.FindNode("fade")
  m.top.FindNode("beatOn").fieldToInterp = "splash.tick"
  m.top.FindNode("fadeOn").fieldToInterp = "splash.opacity"
  m.fade.ObserveField("state", "onFade")
  m.limit = m.top.FindNode("limit")
  m.limit.ObserveField("fire", "onLimit")
  m.clock = CreateObject("roTimespan")
  m.t = 0.0
  m.playing = false
  m.leaving = false
end sub

sub begin()
  m.limit.control = "start"
  if m.top.skipDrawing then
    m.t = 2.6
  else
    m.box.visible = true
  end if
  m.box.ObserveField("loadStatus", "onLoaded")
  onLoaded()
end sub

' Drawing starts as soon as the first pictures are in memory (normally right away)
sub onLoaded()
  if m.playing or m.leaving then return
  if not m.top.skipDrawing and not settled(m.box) then return
  m.playing = true
  m.clock.Mark()
  m.beat.control = "start"
end sub

function settled(n as object) as boolean
  return n.loadStatus = "ready" or n.loadStatus = "failed"
end function

' The box draws from 0 to 1.7 s and the wave from 1.2 to 2.6 s and stays put as the finished logo.
' A second later, if the app still isn't ready, the still wave fades into the rolling one (8 frames), which picks up speed for
' 1.4 s and then rolls once every 1.4 s.
' If the TV is busy and misses a few pictures, the drawing carries on from where it was instead of jumping ahead.
sub onTick()
  if not m.playing then return
  if m.leaving and m.t < 3.6 then return ' fading away as the finished logo
  dt = m.clock.TotalMilliseconds() / 1000
  m.clock.Mark()
  if dt > 0.05 then dt = 0.05
  ' The rest of the box (from picture 15) and the wave are bigger and load meanwhile. If one is late, the drawing waits for it.
  if m.t < 0.5 and m.t + dt >= 0.5 and not settled(m.box2) then return
  if m.t < 1.2 and m.t + dt >= 1.2 and not settled(m.wave) then return
  m.t = m.t + dt
  if m.t < 0.5 then
    m.box.frame = Int(m.t * 30)
  else if m.t < 1.7 then
    m.box2.frame = Int(m.t * 30) - 15
    m.box2.visible = true
    m.box.visible = false
  else if not m.boxed.visible then
    m.boxed.visible = true
    m.box.visible = false
    m.box2.visible = false
    m.box2.uri = "" ' its big picture isn't needed any more
  end if
  if m.t >= 1.2 then
    n = Int((m.t - 1.2) * 30)
    if n > 41 then n = 41
    if m.t >= 3.6 then n = 42 + Int((m.t - 3.6) * 30)
    if n >= 50 then
      s = m.t - 3.6 - 8 / 30
      if s < 1.4 then rolled = 10.7143 * s * s else rolled = 30 * s - 21 ' in frames, 42 to a roll
      n = 50 + Int(rolled) mod 42
    end if
    m.wave.frame = n
    m.wave.visible = true
    if m.t >= 2.6 then m.unlit.visible = false ' all lit, and it mustn't show behind the rolling wave
  end if
  leave()
end sub

sub onReady()
  leave()
end sub

sub leave()
  if m.leaving or m.t < 2.6 then return
  if not m.top.drawn then m.top.drawn = true
  if not m.top.ready then return
  m.leaving = true
  m.fade.control = "start"
end sub

' Whatever happens, never in the way for good
sub onLimit()
  m.t = 2.6
  m.top.ready = true
  leave()
end sub

sub onFade()
  if m.fade.state <> "stopped" or m.top.gone then return
  m.beat.control = "stop"
  m.top.gone = true
end sub

' Nothing to press yet. Back still leaves the app.
function onKeyEvent(key as string, press as boolean) as boolean
  return key <> "back"
end function
