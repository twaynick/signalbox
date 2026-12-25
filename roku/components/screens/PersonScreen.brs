sub init()
  roomForCard(["name"])
  paintAccent(m.top)
  m.top.FindNode("name").font = fnt("bold", 64)
  m.top.FindNode("facts").font = fnt("regular", 28)
  m.top.FindNode("bio").font = fnt("regular", 28)
  m.top.FindNode("initials").font = fnt("mono", 72)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.rows = m.top.FindNode("rows")
  m.rows.rowLabelFont = fnt("mono", 26)
  m.rows.ObserveField("rowItemSelected", "onSelect")
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.data = invalid then
    m.top.FindNode("status").text = "Loading…"
    apiCall("person", "GET", "/api/tv/person/" + m.top.args.id)
  end if
  m.rows.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub handleApi(_id as string, r as object)
  status = m.top.FindNode("status")
  if not r.ok or r.data = invalid then
    status.text = errorText(r)
    return
  end if
  d = r.data
  m.data = d
  status.text = ""
  m.top.FindNode("name").text = d.name
  m.top.FindNode("facts").text = d.facts.Join("  ·  ")
  words = d.bio
  if d.note <> "" then words = d.note
  ' One paragraph: a blank line would use up one of the three there's room for
  words = words.Replace(Chr(10) + Chr(10), " ").Replace(Chr(10), " ")
  m.top.FindNode("bio").text = words
  if orEmpty(d.photo) <> "" then
    m.top.FindNode("photo").uri = mediaUrl(d.photo)
  else
    m.top.FindNode("photo").uri = "pkg:/images/poster_blank.png"
    m.top.FindNode("initials").text = UCase(Left(d.name, 1))
  end if
  m.top.FindNode("who").visible = true

  root = CreateObject("roSGNode", "ContentNode")
  addRow(root, "IN YOUR LIBRARY", d.library)
  addRow(root, "MOVIES", d.movies)
  addRow(root, "SHOWS", d.shows)
  m.rows.content = root
  if root.GetChildCount() = 0 then status.text = "Nothing else found for them."
end sub

sub addRow(root as object, title as string, list as object)
  if list.Count() = 0 then return
  line = root.CreateChild("ContentNode")
  line.title = title
  for each x in list
    sub_ = orEmpty(x.year)
    if x.role <> "" then
      if sub_ <> "" then sub_ = sub_ + " · "
      sub_ = sub_ + x.role
    end if
    badge = ""
    if x.hasFile <> true then
      if x.libraryId <> invalid then
        badge = "Tracked"
      else if x.listed = true then
        badge = "On Watchlist"
      end if
    end if
    item(line, { title: x.title, ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl(x.poster), mkind: x.type, ext: x.extId.ToStr(), lib: orEmpty(x.libraryId), badge: badge, badgeColor: theme().amber, pct: 0 })
  end for
end sub

' In the library: its page. Not yet: the same kind of page, with Add to Watchlist and the trailer.
sub onSelect()
  f = m.rows.rowItemSelected
  x = m.rows.content.GetChild(f[0]).GetChild(f[1])
  if x.lib <> "" then
    go("DetailsScreen", { kind: x.mkind, id: x.lib })
  else
    go("TitleScreen", { kind: x.mkind, ext: x.ext })
  end if
end sub
