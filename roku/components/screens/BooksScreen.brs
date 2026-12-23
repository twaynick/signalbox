sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("status").font = fnt("regular", 32)
  m.rows = m.top.FindNode("rows")
  m.rows.rowLabelFont = fnt("mono", 26)
  m.rows.ObserveField("rowItemSelected", "onSelect")
  m.rows.ObserveField("rowItemFocused", "onScroll")
  m.perRow = 7
  m.libs = []
  m.lib = 0
  m.offset = 0
  m.busy = false
  m.last = invalid
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.rows.content = invalid then
    m.top.FindNode("status").text = "Loading…"
    apiCall("home", "GET", "/api/tv/books/home")
  end if
  if m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then m.rows.SetFocus(true) else m.top.SetFocus(true)
end sub

' Back from a book: it's in Continue listening now, or further along
sub onResumed()
  apiCall("again", "GET", "/api/tv/books/home")
end sub
sub onLeaving()
end sub

sub handleApi(id as string, r as object)
  if id = "more" then
    onMore(r)
    return
  end if
  if id = "again" then
    if r.ok and m.rows.content <> invalid then freshen(r.data.reading)
    return
  end if
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  root = CreateObject("roSGNode", "ContentNode")
  if r.data.reading.Count() > 0 then fillRow(root, "CONTINUE LISTENING", r.data.reading)
  if r.data.recent.Count() > 0 then fillRow(root, "RECENTLY ADDED", r.data.recent)
  if root.GetChildCount() = 0 then
    status.text = "No books yet. They show up here once Audiobookshelf has scanned them."
    return
  end if
  status.text = ""
  m.rows.content = root
  if mayFocus() then m.rows.SetFocus(true)
  for each l in r.data.libraries
    if l.total > 0 then m.libs.Push(l)
  end for
  more()
end sub

sub fillRow(root as object, title as string, list as object)
  row = root.CreateChild("ContentNode")
  row.title = title
  for each x in list
    bookTile(row, x)
  end for
end sub

' The Continue listening row alone, so the place in the list stays put
sub freshen(reading as object)
  root = m.rows.content
  first = root.GetChild(0)
  has = first <> invalid and first.title = "CONTINUE LISTENING"
  f = m.rows.rowItemFocused
  if reading.Count() = 0 then
    if has then root.RemoveChild(first)
    return
  end if
  row = CreateObject("roSGNode", "ContentNode")
  row.title = "CONTINUE LISTENING"
  for each x in reading
    bookTile(row, x)
  end for
  if has then
    root.ReplaceChild(row, 0)
  else
    root.InsertChild(row, 0)
    if f <> invalid and f.Count() = 2 then m.rows.jumpToRowItem = [f[0] + 1, f[1]]
  end if
end sub

sub more()
  if m.busy or m.lib >= m.libs.Count() then return
  m.busy = true
  apiCall("more", "GET", "/api/tv/books/list?sort=title&limit=70&offset=" + m.offset.ToStr() + "&library=" + m.libs[m.lib].id)
end sub

sub onMore(r as object)
  m.busy = false
  if not r.ok then return ' scrolling on asks again
  root = m.rows.content
  for each x in r.data.items
    ' Fill the last row up to 7, then start a new one; the first of a library carries its name
    if m.last = invalid or m.last.GetChildCount() >= m.perRow then
      label = " "
      if m.last = invalid then
        label = "ALL BOOKS"
        if m.libs.Count() > 1 then label = UCase(m.libs[m.lib].name)
      end if
      m.last = root.CreateChild("ContentNode")
      m.last.title = label
    end if
    bookTile(m.last, x)
  end for
  m.offset = m.offset + r.data.items.Count()
  if r.data.items.Count() = 0 or m.offset >= r.data.total then
    m.lib = m.lib + 1
    m.offset = 0
    m.last = invalid
    onScroll() ' a short library: the next one may fit on screen already
  end if
end sub

' The next page when they get near the end
sub onScroll()
  if m.rows.content = invalid or m.libs.Count() = 0 then return
  row = 0
  f = m.rows.rowItemFocused
  if f <> invalid and f.Count() = 2 then row = f[0]
  if row > m.rows.content.GetChildCount() - 5 then more()
end sub

sub onSelect()
  f = m.rows.rowItemSelected
  x = m.rows.content.GetChild(f[0]).GetChild(f[1])
  go("BookScreen", { id: x.sid })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  return false
end function
