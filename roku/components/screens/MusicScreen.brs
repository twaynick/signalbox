sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("status").font = fnt("regular", 32)
  m.rows = m.top.FindNode("rows")
  m.rows.rowLabelFont = fnt("mono", 26)
  m.rows.ObserveField("rowItemSelected", "onSelect")
  watchLoading(m.top.FindNode("status"))
end sub

sub onTakeFocus()
  if m.rows.content = invalid then
    m.top.FindNode("status").text = "Loading…"
    apiCall("home", "GET", "/api/tv/music/home")
  end if
  if m.rows.content <> invalid and m.rows.content.GetChildCount() > 0 then m.rows.SetFocus(true) else m.top.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub handleApi(id as string, r as object)
  if id <> "home" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  root = CreateObject("roSGNode", "ContentNode")
  for each def in [["newest", "Recently added"], ["recent", "Played lately"], ["frequent", "Played most"], ["artists", "Artists"], ["all", "All albums"], ["random", "Something different"]]
    list = r.data[def[0]]
    if list <> invalid and list.Count() > 0 then
      rowNode = root.CreateChild("ContentNode")
      rowNode.title = UCase(def[1])
      for each a in list
        if def[0] = "artists" then
          item(rowNode, { title: a.name, HDPosterUrl: mediaUrl(a.cover), ShortDescriptionLine1: countText(a.albums, "album", "albums"), sid: a.id, round: true })
        else
          sub_ = a.artist
          if a.year <> invalid then sub_ = sub_ + " · " + a.year.ToStr()
          item(rowNode, { title: a.title, HDPosterUrl: mediaUrl(a.cover), ShortDescriptionLine1: sub_, sid: a.id, round: false })
        end if
      end for
    end if
  end for
  if root.GetChildCount() = 0 then
    status.text = "No music yet. Navidrome shows albums once it has scanned your music."
    return
  end if
  status.text = ""
  m.rows.content = root
  if mayFocus() then m.rows.SetFocus(true)
end sub

sub onSelect()
  f = m.rows.rowItemSelected
  x = m.rows.content.GetChild(f[0]).GetChild(f[1])
  if x.round then go("ArtistScreen", { id: x.sid }) else go("AlbumScreen", { id: x.sid })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  return false
end function
