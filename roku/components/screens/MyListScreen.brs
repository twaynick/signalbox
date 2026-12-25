sub init()
  m.global.ObserveField("npUp", "makeWay")
  makeWay()
  m.top.FindNode("title").font = fnt("bold", 72)
  live = m.top.FindNode("live")
  live.font = fnt("mono", 26)
  who = m.global.profileName
  if who = invalid then who = ""
  live.text = "UPDATES LIVE · " + UCase(who)
  m.top.FindNode("empty").font = fnt("regular", 34)
  m.list = m.top.FindNode("list")
  m.list.ObserveField("itemSelected", "onSelect")
  m.refresh = m.top.FindNode("refresh")
  m.refresh.ObserveField("fire", "load")
  m.states = {}
  hint = m.top.FindNode("hint")
  hint.font = fnt("mono", 24)
  ' Admins on their own TV: * on a title opens Find releases (search the indexers and grab one)
  if m.global.canReleases = true then hint.text = "PRESS * ON A TITLE TO FIND RELEASES AND GRAB ONE YOURSELF"
end sub

sub onTakeFocus()
  if m.loaded <> true then
    m.loaded = true
    load()
    m.refresh.control = "start"
  end if
  if m.list.content <> invalid and m.list.content.GetChildCount() > 0 then
    m.list.SetFocus(true)
  else
    m.top.SetFocus(true)
  end if
end sub
sub onResumed()
  load()
end sub
sub onLeaving()
  m.refresh.control = "stop"
end sub

sub load()
  if not m.top.visible then return
  apiCall("list", "GET", "/api/tv/list")
end sub

sub handleApi(id as string, r as object)
  if id = "pick" then
    if not r.ok then
      showToast("Couldn't add it", errorText(r))
      return
    end if
    go("ReleasesScreen", { kind: r.data.kind, id: r.data.id.ToStr() })
    load()
    return
  end if
  if id <> "list" or not r.ok then return
  items = r.data.items
  first = m.states.Count() = 0
  ' Tell them when something finishes while they're looking
  for each x in items
    key = x.id.ToStr()
    if not first and m.states.DoesExist(key) and m.states[key] <> "ready" and x.progress.state = "ready" then showToast(x.title + " is ready", "Press OK on it to watch")
    m.states[key] = x.progress.state
  end for
  root = m.list.content
  same = root <> invalid and root.GetChildCount() = items.Count()
  if same then
    for i = 0 to items.Count() - 1
      if root.GetChild(i).rid <> items[i].id.ToStr() then same = false
    end for
  end if
  if same then
    ' Update in place so the focus doesn't jump
    for i = 0 to items.Count() - 1
      n = root.GetChild(i)
      p = items[i].progress
      n.label = p.label
      n.state = p.state
      n.pct = p.pct
      n.why = whyLine(items[i])
      if items[i].libraryId <> invalid then n.lib = items[i].libraryId.ToStr()
    end for
  else
    root = CreateObject("roSGNode", "ContentNode")
    for each x in items
      lib = ""
      if x.libraryId <> invalid then lib = x.libraryId.ToStr()
      ext = ""
      if x.extId <> invalid then ext = x.extId.ToStr()
      item(root, { title: x.title, HDPosterUrl: mediaUrl(x.poster), rid: x.id.ToStr(), mkind: x.type, lib: lib, ext: ext, label: x.progress.label, state: x.progress.state, pct: x.progress.pct, why: whyLine(x) })
    end for
    m.list.content = root
  end if
  empty = m.top.FindNode("empty")
  if items.Count() = 0 then
    empty.text = "Your Watchlist is empty. Use Search on the home screen to add a movie or show. Things on your Plex or Jellyfin watchlist show up here too."
  else
    empty.text = ""
    if mayFocus() and not m.list.HasFocus() then m.list.SetFocus(true)
  end if
end sub

' The grey line under the bar: the reason, plus where it came from when it's on their Plex or Jellyfin watchlist
function whyLine(x as object) as string
  why = orEmpty(x.progress.why)
  src = orEmpty(x.from)
  if src = "" then return why
  if why = "" then return "From your " + src
  return why + "  ·  " + src
end function

function onKeyEvent(key as string, press as boolean) as boolean
  if not press or key <> "options" then return false
  if m.global.canReleases <> true then
    if m.global.releasesWhy = invalid or m.global.releasesWhy = "" then return false
    showToast("Find releases isn't available here", m.global.releasesWhy)
    return true
  end if
  if m.list.content = invalid or m.list.content.GetChildCount() = 0 then return false
  x = m.list.content.GetChild(m.list.itemFocused)
  if x = invalid then return false
  if x.lib <> "" then
    go("ReleasesScreen", { kind: x.mkind, id: x.lib })
  else if x.ext <> "" then
    ' Not in Radarr/Sonarr yet (a watchlist title or a request waiting): add it without searching, then pick
    showToast("Adding " + x.title, "Then you can pick a release.")
    apiCall("pick", "POST", "/api/tv/list/pick", keepCase(["type", x.mkind, "extId", x.ext.ToInt()]))
  else
    showToast(x.title, "Radarr or Sonarr can't look this one up yet.")
  end if
  return true
end function

sub onSelect()
  x = m.list.content.GetChild(m.list.itemSelected)
  if x.lib = "" then
    if x.ext <> "" and (x.mkind = "movie" or x.mkind = "show") then
      go("TitleScreen", { kind: x.mkind, ext: x.ext })
    else
      showToast(x.title, x.why)
    end if
    return
  end if
  go("DetailsScreen", { kind: x.mkind, id: x.lib })
end sub
