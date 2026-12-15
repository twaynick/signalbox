sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("count").font = fnt("mono", 26)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.tabs = m.top.FindNode("tabs")
  m.tabs.textFont = fnt("mono", 26)
  m.tabs.focusedTextFont = fnt("mono", 26)
  m.tabs.buttons = ["MOVIES", "SHOWS"]
  m.tabs.ObserveField("buttonSelected", "onTab")
  m.tabs.ObserveField("buttonFocused", "onTab")
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("itemSelected", "onSelect")
  m.grid.ObserveField("itemFocused", "onScroll")
  m.tab = "movies"
end sub

sub onTakeFocus()
  if m.grid.content = invalid then load(true)
  if m.inGrid = true then
    m.grid.SetFocus(true)
  else
    m.tabs.SetFocus(true)
  end if
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub onTab()
  t = "movies"
  if m.tabs.buttonFocused = 1 then t = "shows"
  if t = m.tab and m.grid.content <> invalid then return
  m.tab = t
  load(true)
end sub

sub load(reset as boolean)
  if reset then
    m.offset = 0
    m.total = -1
    m.grid.content = CreateObject("roSGNode", "ContentNode")
    m.top.FindNode("status").text = "Loading…"
  end if
  if m.loading = true then return
  m.loading = true
  apiCall("page-" + m.tab, "GET", "/api/tv/library/" + m.tab + "?sort=added&limit=70&offset=" + m.offset.ToStr())
end sub

sub handleApi(id as string, r as object)
  m.loading = false
  if id <> "page-" + m.tab then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  root = m.grid.content
  for each x in r.data.items
    sub_ = ""
    if x.year <> invalid then sub_ = x.year.ToStr()
    if x.episodes <> invalid then sub_ = x.episodes.ToStr() + " episodes"
    pct = 0
    if x.progress <> invalid and x.progress.done <> true then pct = x.progress.pct
    item(root, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, sid: x.id.ToStr(), pct: pct })
  end for
  m.offset = m.offset + r.data.items.Count()
  m.total = r.data.total
  word = " movies"
  if m.tab = "shows" then word = " shows"
  m.top.FindNode("count").text = m.total.ToStr() + UCase(word)
  if root.GetChildCount() = 0 then
    status.text = "Nothing here yet."
  else
    status.text = ""
  end if
end sub

' Load the next page when they get near the end
sub onScroll()
  if m.total > 0 and m.offset < m.total and m.grid.itemFocused > m.offset - 15 then load(false)
end sub

sub onSelect()
  x = m.grid.content.GetChild(m.grid.itemSelected)
  kind = "movie"
  if m.tab = "shows" then kind = "show"
  go("DetailsScreen", { kind: kind, id: x.sid })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "down" and m.tabs.IsInFocusChain() and m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 then
    m.inGrid = true
    m.grid.SetFocus(true)
    return true
  end if
  if key = "up" and m.grid.HasFocus() then
    m.inGrid = false
    m.tabs.SetFocus(true)
    return true
  end if
  return false
end function
