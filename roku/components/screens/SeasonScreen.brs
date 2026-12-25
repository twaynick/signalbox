sub init()
  roomForCard(["show", "title"])
  m.top.FindNode("show").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("count").font = fnt("regular", 28)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("hint").font = fnt("mono", 22)
  m.list = m.top.FindNode("seasonList")
  m.list.ObserveField("itemFocused", "onSeasonFocused")
  m.list.ObserveField("itemSelected", "onSeasonSelected")
  m.episodes = m.top.FindNode("episodes")
  m.episodes.ObserveField("itemSelected", "onEpisode")
  m.zone = "episodes"
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    load()
  end if
  focusZone(m.zone)
end sub
sub onResumed()
  ' Back from an episode's page: stay on that one
  if m.zone = "episodes" and m.episodes.content <> invalid then m.keepEp = m.episodes.itemFocused
  load() ' what's watched changed
end sub
sub onLeaving()
end sub

sub load()
  apiCall("show", "GET", "/api/tv/show/" + m.top.args.showId)
end sub

sub focusZone(z as string)
  if z = "episodes" and m.episodes.content <> invalid and m.episodes.content.GetChildCount() > 0 then
    m.zone = "episodes"
    m.episodes.SetFocus(true)
  else if m.list.content <> invalid and m.list.content.GetChildCount() > 0 then
    m.zone = "seasons"
    m.list.SetFocus(true)
  else
    m.top.SetFocus(true)
  end if
end sub

sub handleApi(id as string, r as object)
  if id = "mark" then
    if not r.ok then
      showToast("Couldn't save that", errorText(r))
      m.keepEp = -1
      return
    end if
    if r.data.watched = true then showToast("Marked watched", "") else showToast("Marked unwatched", "")
    load()
    return
  end if
  if id <> "show" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  status.text = ""
  d = r.data
  m.data = d
  m.top.FindNode("show").text = UCase(d.title)
  if d.fanart <> invalid then m.top.FindNode("backdrop").uri = mediaUrl(d.fanart)
  root = CreateObject("roSGNode", "ContentNode")
  pick = 0
  want = m.top.args.season
  if m.season <> invalid then want = m.season ' a reload keeps the season on screen
  for i = 0 to d.seasonInfo.Count() - 1
    s = d.seasonInfo[i]
    item(root, { title: "Season " + s.number.ToStr(), w: 368, pad: 34, big: false, now: false })
    if s.number = want then pick = i
  end for
  m.list.content = root
  m.list.jumpToItem = pick
  showSeason(pick)
  if m.top.visible then focusZone(m.zone)
end sub

' Fill the right side with one season's episodes, starting at the one that's up next
sub showSeason(i as integer)
  if m.data = invalid or i >= m.data.seasonInfo.Count() then return
  s = m.data.seasonInfo[i]
  m.season = s.number
  ' The one on screen stays marked in the list while you're on the episodes
  for k = 0 to m.list.content.GetChildCount() - 1
    m.list.content.GetChild(k).now = (k = i)
  end for
  m.top.FindNode("title").text = "Season " + s.number.ToStr()
  count = s.episodes.ToStr() + " episode"
  if s.episodes <> 1 then count = count + "s"
  if s.watched > 0 then count = count + "  ·  " + s.watched.ToStr() + " watched"
  m.top.FindNode("count").text = count
  root = CreateObject("roSGNode", "ContentNode")
  start = -1
  k = 0
  for each e in m.data.episodes
    if e.season = s.number then
      meta = []
      if e.runtime <> invalid and e.runtime > 0 then meta.Push(e.runtime.ToStr() + " min")
      if e.airDate <> invalid then meta.Push(dateText(e.airDate))
      pct = 0
      done = false
      if e.progress <> invalid then
        pct = e.progress.pct
        done = e.progress.done = true
      end if
      if e.id = m.data.next then start = k
      item(root, { title: e.title, ShortDescriptionLine1: meta.Join("  ·  "), HDPosterUrl: mediaUrl(e.still), number: e.number.ToStr(), eid: e.id.ToStr(), pct: pct, done: done, text: orEmpty(e.overview) })
      k = k + 1
    end if
  end for
  m.episodes.content = root
  ' After marking one, stay on it; otherwise start at the one that's up next
  if m.keepEp <> invalid and m.keepEp >= 0 and m.keepEp < k then
    m.episodes.jumpToItem = m.keepEp
    m.keepEp = -1
  else if start >= 0 then
    m.episodes.jumpToItem = start
  end if
end sub

sub onSeasonFocused()
  if m.data = invalid then return
  i = m.list.itemFocused
  if m.data.seasonInfo[i] <> invalid and m.data.seasonInfo[i].number <> m.season then showSeason(i)
end sub

sub onSeasonSelected()
  focusZone("episodes")
end sub

sub onEpisode()
  e = m.episodes.content.GetChild(m.episodes.itemSelected)
  go("DetailsScreen", { kind: "episode", id: e.eid })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  ' The remote's Play button plays an episode without opening its page
  if key = "play" and m.zone = "episodes" and m.episodes.content <> invalid then
    e = m.episodes.content.GetChild(m.episodes.itemFocused)
    if e <> invalid then go("PlayerScreen", { kind: "episode", id: e.eid, from: -1 })
    return true
  end if
  ' * on an episode: mark it watched, or unwatched if it already is
  if key = "options" and m.zone = "episodes" and m.episodes.content <> invalid then
    e = m.episodes.content.GetChild(m.episodes.itemFocused)
    if e <> invalid then
      m.keepEp = m.episodes.itemFocused
      apiCall("mark", "POST", "/api/tv/progress/mark", keepCase(["kind", "episode", "id", e.eid.ToInt(), "watched", e.done <> true]))
    end if
    return true
  end if
  if key = "left" and m.zone = "episodes" then
    focusZone("seasons")
    return true
  end if
  if key = "right" and m.zone = "seasons" then
    focusZone("episodes")
    return true
  end if
  return false
end function
