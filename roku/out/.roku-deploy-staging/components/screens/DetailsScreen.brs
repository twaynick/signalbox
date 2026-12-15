sub init()
  m.top.FindNode("title").font = fnt("bold", 72)
  m.top.FindNode("meta").font = fnt("regular", 30)
  m.top.FindNode("chips").font = fnt("mono", 24)
  m.top.FindNode("overview").font = fnt("regular", 30)
  m.top.FindNode("progress").font = fnt("regular", 24)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.buttons = m.top.FindNode("buttons")
  m.buttons.textFont = fnt("mono", 28)
  m.buttons.focusedTextFont = fnt("mono", 28)
  m.buttons.ObserveField("buttonSelected", "onButton")
  m.episodes = m.top.FindNode("episodes")
  m.episodes.ObserveField("itemSelected", "onEpisode")
  m.actions = []
end sub

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    load()
  end if
  focusButtons()
end sub
sub onResumed()
  load() ' progress changed after watching
end sub
sub onLeaving()
end sub

sub load()
  apiCall("item", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id)
end sub

sub focusButtons()
  if m.actions.Count() > 0 then
    m.buttons.SetFocus(true)
  else
    m.top.SetFocus(true)
  end if
end sub

sub handleApi(id as string, r as object)
  if id <> "item" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  status.text = ""
  d = r.data
  m.data = d
  m.top.FindNode("title").text = d.title
  pu = mediaUrl(d.poster)
  if pu = "" then pu = "pkg:/images/poster_blank.png"
  m.top.FindNode("poster").uri = pu
  if d.fanart <> invalid then m.top.FindNode("backdrop").uri = mediaUrl(d.fanart)
  meta = []
  if d.year <> invalid then meta.Push(d.year.ToStr())
  if d.runtime <> invalid and d.runtime > 0 then meta.Push(minutesText(d.runtime * 60))
  if d.network <> invalid and d.network <> "" then meta.Push(d.network)
  if d.rating <> invalid and d.rating <> "" then meta.Push(d.rating)
  if d.genres <> invalid and d.genres.Count() > 0 then meta.Push(d.genres.Join(", "))
  m.top.FindNode("meta").text = meta.Join("   ·   ")
  m.top.FindNode("overview").text = d.overview
  labels = []
  m.actions = []
  progress = m.top.FindNode("progress")
  progress.text = ""
  if m.top.args.kind = "movie" then
    chips = []
    if d.file <> invalid then
      if d.file.quality <> "" then chips.Push(d.file.quality)
      if d.file.play <> invalid and d.file.play.label <> "" then chips.Push(d.file.play.label)
    end if
    m.top.FindNode("chips").text = UCase(chips.Join("   ·   "))
    p = d.progress
    if p <> invalid and p.done <> true and p.pos > 30 then
      labels.Push("▶  RESUME AT " + clockText(p.pos))
      m.actions.Push({ kind: "movie", id: d.id.ToStr(), from: -1 })
      labels.Push("START OVER")
      m.actions.Push({ kind: "movie", id: d.id.ToStr(), from: 0 })
      progress.text = p.pct.ToStr() + "% watched · " + minutesText(p.dur - p.pos) + " left"
    else
      labels.Push("▶  PLAY")
      m.actions.Push({ kind: "movie", id: d.id.ToStr(), from: 0 })
    end if
    m.episodes.visible = false
  else
    m.top.FindNode("chips").text = UCase(d.episodes.Count().ToStr() + " episodes on the server")
    if d.next <> invalid then
      for each e in d.episodes
        if e.id = d.next then
          verb = "▶  PLAY"
          if e.progress <> invalid and e.progress.done <> true and e.progress.pos > 30 then verb = "▶  RESUME"
          labels.Push(verb + " S" + e.season.ToStr() + " · E" + e.number.ToStr())
          m.actions.Push({ kind: "episode", id: e.id.ToStr(), from: -1 })
        end if
      end for
    end if
    root = CreateObject("roSGNode", "ContentNode")
    for each e in d.episodes
      meta = "S" + e.season.ToStr() + " · E" + e.number.ToStr()
      if e.runtime <> invalid and e.runtime > 0 then meta = meta + "   ·   " + e.runtime.ToStr() + " min"
      pct = 0
      done = false
      if e.progress <> invalid then
        pct = e.progress.pct
        done = e.progress.done = true
      end if
      item(root, { title: e.title, ShortDescriptionLine1: meta, number: e.number.ToStr(), eid: e.id.ToStr(), pct: pct, done: done })
    end for
    m.episodes.content = root
    m.episodes.visible = root.GetChildCount() > 0
    ' Start the list at the episode that's up next
    for i = 0 to d.episodes.Count() - 1
      if d.episodes[i].id = d.next then m.episodes.jumpToItem = i
    end for
  end if
  m.buttons.buttons = labels
  if m.top.visible and not m.episodes.HasFocus() then focusButtons()
end sub

sub onButton()
  a = m.actions[m.buttons.buttonSelected]
  go("PlayerScreen", { kind: a.kind, id: a.id, from: a.from })
end sub

sub onEpisode()
  e = m.episodes.content.GetChild(m.episodes.itemSelected)
  go("PlayerScreen", { kind: "episode", id: e.eid, from: -1 })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "down" and m.buttons.IsInFocusChain() and m.episodes.visible then
    m.episodes.SetFocus(true)
    return true
  end if
  if key = "up" and m.episodes.HasFocus() then
    focusButtons()
    return true
  end if
  return false
end function

sub handleNothing()
end sub
