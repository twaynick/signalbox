sub init()
  m.global.ObserveField("menuOpen", "paintButtons") ' no button is lit while the remote is on the now-playing card
  m.top.FindNode("kicker").font = fnt("mono", 26)
  m.top.FindNode("title").font = fnt("bold", 80)
  m.top.FindNode("meta").font = fnt("regular", 30)
  m.top.FindNode("overview").font = fnt("regular", 30)
  m.top.FindNode("progress").font = fnt("regular", 24)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("rowLabel").font = fnt("mono", 26)
  m.buttonBox = m.top.FindNode("buttons")
  m.seasons = m.top.FindNode("seasons")
  m.seasons.ObserveField("rowItemSelected", "onSeason")
  m.cast = m.top.FindNode("cast")
  m.cast.ObserveField("rowItemSelected", "onPerson")
  m.similar = m.top.FindNode("similar")
  m.similar.ObserveField("rowItemSelected", "onSimilar")
  m.top.FindNode("moreLabel").font = fnt("mono", 26)
  m.extras = m.top.FindNode("extras")
  m.extras.ObserveField("rowItemSelected", "onExtra")
  m.top.FindNode("extrasLabel").font = fnt("mono", 26)
  m.series = m.top.FindNode("series")
  m.series.ObserveField("rowItemSelected", "onSeries")
  m.top.FindNode("seriesLabel").font = fnt("mono", 26)
  m.top.FindNode("castLabel").font = fnt("mono", 26)
  m.page = m.top.FindNode("page")
  m.preview = m.top.FindNode("preview")
  m.preview.ObserveField("state", "onPreviewState")
  m.pvTimer = m.top.FindNode("pvTimer")
  m.pvTimer.ObserveField("fire", "startPreview")
  m.top.ObserveField("visible", "onVisible")
  ' Asks the server every 2 seconds while it fetches a YouTube trailer
  m.ytTimer = m.top.CreateChild("Timer")
  m.ytTimer.duration = 2
  m.ytTimer.ObserveField("fire", "askYoutube")
  m.ytAsks = 0
  ' Asks every 5 seconds while Trailarr downloads a trailer for the preview
  m.taTimer = m.top.CreateChild("Timer")
  m.taTimer.duration = 5
  m.taTimer.ObserveField("fire", "askTrailarr")
  m.taAsks = 0
  m.ytState = "" ' "", fetching, ready or failed
  m.trailarr = false ' Trailarr connected: titles here get their trailer from it
  m.wantsPreview = false
  m.btns = []
  m.actions = []
  m.btnIndex = 0
  m.zone = "buttons"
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
  load() ' what's watched changed
end sub
sub onLeaving()
  stopPreview()
end sub

' Another screen on top (the player, a season): the preview stops, and starts again on the way back
sub onVisible()
  if m.top.visible then
    if m.pvPlan <> invalid then m.pvTimer.control = "start"
    ' Came back while Trailarr was still getting it: keep asking
    if m.pvPlan = invalid and m.trailer = invalid and m.trailarr and m.taAsks > 0 and m.taAsks < 36 then m.taTimer.control = "start"
  else
    stopPreview()
  end if
end sub

' The trailer file plays (with sound, once through) behind the page, like Netflix. Played as it is when the TV can,
' otherwise converted while it plays (a trailer is short, and it stops when the page closes).
sub startPreview()
  if m.pvPlan = invalid or not m.top.visible or m.qrBox <> invalid or soundOn() then return
  c = CreateObject("roSGNode", "ContentNode")
  c.url = mediaUrl(m.pvPlan.url)
  if m.pvPlan.streamFormat <> invalid and m.pvPlan.streamFormat <> "" then c.streamFormat = m.pvPlan.streamFormat
  m.preview.content = c
  m.preview.mute = false
  m.preview.opacity = 0
  m.preview.visible = true
  m.preview.control = "play"
end sub

sub onPreviewState()
  st = m.preview.state
  if st = "playing" and m.preview.opacity = 0 then
    m.top.FindNode("pvFade").control = "start"
  else if st = "error" then
    m.pvPlan = invalid ' this TV can't play it: don't try again
    stopPreview()
  else if st = "finished" then
    ' Once through, like Netflix: back to the picture (it plays again after coming back to the page)
    stopPreview()
  end if
end sub

sub stopPreview()
  m.pvTimer.control = "stop"
  if m.preview.visible then
    m.top.FindNode("pvFade").control = "stop"
    m.preview.control = "stop"
    m.preview.content = invalid
    m.preview.visible = false
    m.preview.opacity = 0
  end if
end sub

' A YouTube trailer, on the TV: the server fetches it once and keeps it, then it plays like any file.
' The panel waits for that (or shows a QR code for the phone if YouTube won't give it).
sub playYoutube()
  if m.ytState = "ready" then
    go("PlayerScreen", { kind: "yt", id: m.youtube, from: 0 })
    return
  end if
  stopPreview()
  title = ""
  if m.data <> invalid and m.data.title <> invalid then title = m.data.title
  m.qrBox = m.top.CreateChild("TrailerQr")
  m.qrBox.title = title
  m.qrBox.ObserveField("closed", "closeTrailerQr")
  m.qrBox.ObserveField("ready", "onTrailerReady")
  ' In Radarr/Sonarr with Trailarr connected: Trailarr saves it next to the title (YouTube fetching is only for titles from search)
  if m.trailarr = true then m.qrBox.lib = m.top.args.kind + "/" + idText(m.top.args.id)
  yt = ""
  if m.youtube <> invalid then yt = m.youtube
  m.qrBox.video = yt
  m.qrBox.SetFocus(true)
end sub

sub onTrailerReady()
  extra = m.qrBox.extra
  closeTrailerQr()
  if extra <> invalid and extra <> "" then
    ' Trailarr's file: from now on it's this title's trailer, like any trailer file
    m.trailer = extra
    if m.lastButtons <> invalid then setButtons(m.lastButtons)
    go("PlayerScreen", { kind: "extra", id: extra, from: 0 })
    return
  end if
  m.ytState = "ready"
  go("PlayerScreen", { kind: "yt", id: m.youtube, from: 0 })
end sub

' Fetching it ahead (when previews are on and there's no trailer file): it then plays behind the page
sub askYoutube()
  if m.youtube = invalid then return
  m.ytAsks = m.ytAsks + 1
  apiCall("ytstat", "GET", "/api/tv/trailer/fetch/" + m.youtube)
end sub

sub onYoutube(r as object)
  st = "failed"
  if r.ok and r.data <> invalid then st = orEmpty(r.data.state)
  if st = "ready" then
    m.ytState = "ready"
    if m.trailer = invalid and m.wantsPreview then m.pvPlan = { url: "/api/stream/yt/" + m.youtube, streamFormat: "mp4" }
    if m.pvPlan <> invalid and m.top.visible and m.qrBox = invalid then m.pvTimer.control = "start"
  else if st = "fetching" and m.ytAsks < 90 then
    m.ytTimer.control = "start"
  end if
end sub

' How this TV plays the trailer file (with what it can decode, so it plays as it is whenever it can)
sub askPreviewPlan()
  if m.trailer = invalid then return
  q = ""
  if m.global.caps <> invalid then q = "?" + m.global.caps
  apiCall("pvplan", "GET", "/api/tv/play/extra/" + m.trailer + q)
end sub

sub askTrailarr()
  if not m.top.visible and m.taAsks > 0 then return ' left the page: stop asking
  m.taAsks = m.taAsks + 1
  path = "/api/tv/trailer/get/" + m.top.args.kind + "/" + idText(m.top.args.id)
  if m.youtube <> invalid then path = path + "?yt=" + m.youtube
  apiCall("tastat", "GET", path)
end sub

sub onTrailarr(r as object)
  st = "failed"
  if r.ok and r.data <> invalid then st = orEmpty(r.data.state)
  if st = "ready" and r.data.extra <> invalid then
    m.trailer = orEmpty(r.data.extra)
    if m.lastButtons <> invalid then setButtons(m.lastButtons)
    askPreviewPlan()
  else if st = "fetching" and m.taAsks < 36 then
    m.taTimer.control = "start"
  else if m.youtube <> invalid and m.ytState = "" then
    ' Trailarr couldn't (or isn't reachable): the server fetches the YouTube one instead
    m.ytAsks = 0
    askYoutube()
  end if
end sub

sub closeTrailerQr()
  if m.qrBox = invalid then return
  m.top.RemoveChild(m.qrBox)
  m.qrBox = invalid
  focusZone(m.zone)
  if m.pvPlan <> invalid and m.top.visible then m.pvTimer.control = "start"
end sub

sub load()
  apiCall("item", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id)
  if m.subs = invalid then apiCall("subs", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id + "/subtitles")
  ' Who's in a show or episode is looked up on its own, so the page doesn't wait for it (a movie's comes with the page)
  if m.top.args.kind <> "movie" and m.cast.content = invalid then apiCall("cast", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id + "/cast")
  if m.top.args.kind = "episode" then return
  if m.top.args.kind = "movie" and m.series.content = invalid then apiCall("series", "GET", "/api/tv/movie/" + m.top.args.id + "/collection")
  if m.extras.content = invalid then apiCall("extras", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id + "/extras")
  if m.similar.content = invalid then apiCall("similar", "GET", "/api/tv/" + m.top.args.kind + "/" + m.top.args.id + "/similar")
end sub

function hasItems(r as object) as boolean
  return r.visible and r.content <> invalid and r.content.GetChildCount() > 0 and r.content.GetChild(0).GetChildCount() > 0
end function

function row() as object
  if m.top.args.kind = "show" then return m.seasons
  return m.cast
end function

' Where the focus is: the buttons, the row along the bottom, a show's cast, Trailers and extras, or More like this
' (the page slides up for the last three). Zones without items are skipped.
function zones() as object
  out = ["buttons"]
  if hasItems(row()) then out.Push("row")
  if m.top.args.kind = "show" and hasItems(m.cast) then out.Push("cast")
  if hasItems(m.series) then out.Push("series")
  if hasItems(m.extras) then out.Push("extras")
  if hasItems(m.similar) then out.Push("similar")
  return out
end function

function zoneNode(z as string) as object
  if z = "row" then return row()
  if z = "cast" then return m.cast
  if z = "series" then return m.series
  if z = "extras" then return m.extras
  if z = "similar" then return m.similar
  return invalid
end function

sub focusZone(z as string)
  if z <> "buttons" and not hasItems(zoneNode(z)) then z = "buttons"
  m.zone = z
  n = zoneNode(z)
  if z = "cast" or z = "series" or z = "extras" or z = "similar" then
    m.page.translation = [0, -n.translation[1] + 640]
    n.SetFocus(true)
  else if z = "row" then
    m.page.translation = [0, 0]
    n.SetFocus(true)
  else
    m.page.translation = [0, 0]
    m.buttonBox.SetFocus(true) ' a sibling, so the row gives up the arrow keys
  end if
  paintButtons()
end sub

' The zone above (step -1) or below (step 1) the current one
sub stepZone(dir as integer)
  list = zones()
  at = 0
  for i = 0 to list.Count() - 1
    if list[i] = m.zone then at = i
  end for
  at = at + dir
  if at < 0 or at >= list.Count() then return
  focusZone(list[at])
end sub

sub paintButtons()
  ' Round icons until focused, like Plex: the focused one grows to show its words, so the rest move along
  x = 0
  for i = 0 to m.btns.Count() - 1
    m.btns[i].focused = (m.global.menuOpen <> true and m.zone = "buttons" and i = m.btnIndex)
    m.btns[i].translation = [x, 0]
    x = x + m.btns[i].width + 18
  end for
end sub

sub setButtons(given as object)
  m.lastButtons = given
  list = []
  ' Right next to Play: remember it for later, whether or not it's downloaded (servers before 0.68 don't say)
  mark = invalid
  if m.data <> invalid and m.data.watchlist <> invalid and m.data.watchlist.extId <> invalid then
    w = m.data.watchlist
    if w.id <> invalid then
      mark = { text: "Remove from Watchlist", icon: "marked", action: { watchlist: true } }
    else if w.sources.Count() > 0 then
      mark = { text: "On your Watchlist", icon: "marked", action: { watchlist: true } }
    else
      mark = { text: "Add to Watchlist", icon: "list", action: { watchlist: true } }
    end if
  end if
  if given.Count() = 0 and mark <> invalid then list.Push(mark)
  for i = 0 to given.Count() - 1
    list.Push(given[i])
    if i = 0 and mark <> invalid then list.Push(mark)
  end for
  ' A movie with no file yet still gets its trailer (and Find releases for admins)
  noFile = m.data <> invalid and m.top.args.kind = "movie" and m.data.file = invalid
  if (given.Count() > 0 or noFile) and m.trailer <> invalid then
    list.Push({ text: "Trailer", icon: "trailer", action: { kind: "extra", id: m.trailer, from: 0 } })
  else if (given.Count() > 0 or noFile) and (m.youtube <> invalid or m.trailarr = true) then
    list.Push({ text: "Trailer", icon: "trailer", action: { yt: true } })
  end if
  ' Movies and shows get stars (servers before 0.106 don't say)
  if m.data <> invalid and m.top.args.kind <> "episode" and m.data.stars <> invalid then
    if m.data.stars > 0 then
      list.Push({ text: "Your rating: " + Int(m.data.stars).ToStr() + " of 5", icon: "starred", action: { rate: true } })
    else
      list.Push({ text: "Rate it", icon: "star", action: { rate: true } })
    end if
  end if
  if given.Count() > 0 and m.data <> invalid then list.Push({ text: "Add to playlist", icon: "playlist", action: { playlist: true } })
  if m.top.args.kind <> "show" and m.data <> invalid and m.data.file <> invalid then list.Push({ text: "Watch together", icon: "together", action: { together: true } })
  if given.Count() > 0 then list.Push({ text: subsText(), icon: "cc", action: { subs: true } })
  ' Admins on their own TV: search the indexers and grab a release, like Find releases on the web
  if m.global.canReleases = true and m.data <> invalid then list.Push({ text: "Find releases", icon: "search", action: { releases: true } })
  m.buttonBox.RemoveChildrenIndex(m.buttonBox.GetChildCount(), 0)
  m.btns = []
  m.actions = []
  for each b in list
    n = m.buttonBox.CreateChild("SbButton")
    n.compact = true
    n.icon = orEmpty(b.icon)
    n.primary = b.DoesExist("primary") and b.primary
    n.text = b.text
    m.btns.Push(n)
    m.actions.Push(b.action)
  end for
  if m.btnIndex >= m.btns.Count() then m.btnIndex = 0
  paintButtons()
end sub

sub chips(list as object)
  holder = m.top.FindNode("chips")
  holder.RemoveChildrenIndex(holder.GetChildCount(), 0)
  x = 0
  for each c in list
    if c <> invalid and c <> "" then
      g = holder.CreateChild("Group")
      g.translation = [x, 0]
      bg = g.CreateChild("Poster")
      bg.blendColor = accent().hex + "26"
      tx = g.CreateChild("Label")
      tx.font = fnt("mono", 22)
      tx.color = theme().cyan
      tx.text = UCase(c)
      w = centerChip(bg, tx, 17, 40, 13)
      x = x + w + 12
    end if
  end for
end sub

sub handleApi(id as string, r as object)
  if listsApi(id, r) then return
  if id = "tgWho" then
    askTogether(r)
    return
  end if
  if id = "tgMake" then
    openTogether(r)
    return
  end if
  if id = "series" then
    showSeries(r)
    return
  end if
  if id = "cast" then
    showCast(r)
    return
  end if
  if id = "theme" then
    ' Servers from before themes answer 404. A trailer that's playing already has its own sound.
    if r.ok and r.data <> invalid and orEmpty(r.data.url) <> "" and m.top.visible and not m.preview.visible and m.qrBox = invalid then m.global.musicCmd = { theme: r.data.url, show: idText(m.top.args.id) }
    return
  end if
  if id = "similar" then
    showSimilar(r)
    return
  end if
  if id = "extras" then
    showExtras(r)
    return
  end if
  if id = "ytstat" then
    onYoutube(r)
    return
  end if
  if id = "tastat" then
    onTrailarr(r)
    return
  end if
  if id = "pvplan" then
    ' As it is, or converted on the fly (HLS) when this TV can't play the file itself
    if r.ok and r.data <> invalid and (r.data.mode = "direct" or r.data.mode = "hls") and r.data.url <> invalid then
      m.pvPlan = r.data
      if m.top.visible then m.pvTimer.control = "start"
    end if
    return
  end if
  if id = "subs" then
    m.subs = { tracks: [], note: errorText(r) }
    if r.ok and r.data <> invalid then m.subs = r.data
    if m.lastButtons <> invalid then setButtons(m.lastButtons)
    return
  end if
  if id = "rate" then
    onRated(r)
    return
  end if
  if id = "wlAdd" or id = "wlRemove" then
    onWatchlist(id = "wlAdd", r)
    return
  end if
  if id = "mark" then
    if not r.ok then
      showToast("Couldn't save that", errorText(r))
      return
    end if
    head = "Marked unwatched"
    if r.data.watched = true then head = "Marked watched"
    note = ""
    if r.data.count > 1 then note = r.data.count.ToStr() + " episodes"
    showToast(head, note)
    load()
    return
  end if
  if id <> "item" then return
  status = m.top.FindNode("status")
  if not r.ok then
    status.text = errorText(r)
    return
  end if
  status.text = ""
  d = r.data
  m.data = d
  isShow = m.top.args.kind = "show"
  isEp = m.top.args.kind = "episode"
  if isShow and m.themeAsked <> true then
    m.themeAsked = true
    if not soundOn() then apiCall("theme", "GET", "/api/tv/show/" + idText(m.top.args.id) + "/theme")
  end if
  m.top.FindNode("title").text = d.title
  bd = m.top.FindNode("backdrop")
  if d.fanart <> invalid and d.fanart <> "" then
    bd.uri = mediaUrl(d.fanart)
  else if d.poster <> invalid then
    bd.uri = mediaUrl(d.poster)
  end if
  meta = []
  if d.year <> invalid then meta.Push(d.year.ToStr())
  if d.runtime <> invalid and d.runtime > 0 then meta.Push(minutesText(d.runtime * 60))
  if d.network <> invalid and d.network <> "" then meta.Push(d.network)
  if d.rating <> invalid and d.rating <> "" then meta.Push(d.rating)
  if isEp and orEmpty(d.airDate) <> "" then meta.Push(dateText(d.airDate))
  if d.genres <> invalid and d.genres.Count() > 0 then meta.Push(d.genres.Join(", "))
  m.top.FindNode("meta").text = meta.Join("  ·  ")
  m.top.FindNode("overview").text = orEmpty(d.overview)
  track = m.top.FindNode("track")
  fill = m.top.FindNode("fill")
  progress = m.top.FindNode("progress")
  track.visible = false
  fill.visible = false
  progress.text = ""
  progress.translation = [440, 472]
  buttons = []
  if not isShow then
    ' A movie or an episode: the same page, with one file to play
    kind = m.top.args.kind
    if isEp then
      m.top.FindNode("title").font = fnt("bold", 64)
      m.top.FindNode("kicker").text = UCase(d.show) + "  ·  SEASON " + d.season.ToStr() + "  ·  EPISODE " + d.number.ToStr()
    else
      m.top.FindNode("kicker").text = "MOVIE"
    end if
    list = []
    if d.file <> invalid then
      list.Push(d.file.quality)
      if d.file.play <> invalid and d.file.play.label <> invalid then
        for each part in d.file.play.label.Split(" · ")
          list.Push(part)
        end for
      end if
    end if
    chips(list)
    p = d.progress
    if d.file = invalid then
      ' In Radarr, nothing on disk yet: no Play button, just say so
      progress.text = "Not downloaded yet"
      progress.translation = [0, 472]
    else if p <> invalid and p.done <> true and p.pos > 30 then
      buttons.Push({ text: "Resume " + clockText(p.pos), icon: "play", primary: true, action: { kind: kind, id: d.id.ToStr(), from: -1 } })
      buttons.Push({ text: "Start over", icon: "restart", action: { kind: kind, id: d.id.ToStr(), from: 0 } })
      showProgress(p.pct, p.pct.ToStr() + "% watched  ·  " + minutesText(p.dur - p.pos) + " left")
    else
      buttons.Push({ text: "Play", icon: "play", primary: true, action: { kind: kind, id: d.id.ToStr(), from: 0 } })
      if p <> invalid and p.done = true then progress.text = "Watched"
    end if
    ' Mark watched / unwatched, like Plex
    if d.file <> invalid then
      if p <> invalid and p.done = true then
        buttons.Push({ text: "Mark unwatched", icon: "checked", action: { mark: true, body: ["kind", kind, "id", d.id, "watched", false] } })
      else
        buttons.Push({ text: "Mark watched", icon: "check", action: { mark: true, body: ["kind", kind, "id", d.id, "watched", true] } })
      end if
    end if
    m.seasons.visible = false
    if isEp then
      buttons.Push({ text: "All episodes", icon: "episodes", action: { season: d.season } })
      showSeasonRow()
    else
      ' Cast along the bottom
      fillCast([d.cast])
      if m.cast.visible then m.top.FindNode("rowLabel").text = "CAST" else m.top.FindNode("rowLabel").text = ""
    end if
  else
    m.top.FindNode("kicker").text = "SHOW"
    eps = d.episodes.Count()
    words = eps.ToStr() + " episode"
    if eps <> 1 then words = words + "s"
    chips([d.seasonInfo.Count().ToStr() + " season" + plural(d.seasonInfo.Count()), words])
    ' Play the next episode (or pick up the one in progress)
    for each e in d.episodes
      if e.id = d.next then
        verb = "Play"
        if e.progress <> invalid and e.progress.done <> true and e.progress.pos > 30 then
          verb = "Resume"
          showProgress(e.progress.pct, "S" + e.season.ToStr() + " · E" + e.number.ToStr() + "  ·  " + minutesText(e.progress.dur - e.progress.pos) + " left")
        end if
        buttons.Push({ text: verb + " S" + e.season.ToStr() + " · E" + e.number.ToStr(), icon: "play", primary: true, action: { kind: "episode", id: e.id.ToStr(), from: -1 } })
      end if
    end for
    ' Seen it all: start again from the first episode (Plex's "Play from the start")
    if buttons.Count() = 0 and d.episodes.Count() > 0 then
      e = d.episodes[0]
      buttons.Push({ text: "Watch again S" + e.season.ToStr() + " · E" + e.number.ToStr(), icon: "play", primary: true, action: { kind: "episode", id: e.id.ToStr(), from: 0 } })
    end if
    if d.seasonInfo.Count() > 0 then buttons.Push({ text: "Episodes", icon: "episodes", action: { season: d.seasonInfo[0].number } })
    if d.episodes.Count() > 0 then buttons.Push({ text: "Watched...", icon: "checked", action: { watchedMenu: true } })
    root = CreateObject("roSGNode", "ContentNode")
    line = root.CreateChild("ContentNode")
    for each s in d.seasonInfo
      sub_ = s.episodes.ToStr() + " episode" + plural(s.episodes)
      if s.watched = s.episodes and s.episodes > 0 then sub_ = sub_ + " · watched"
      pct = 0
      if s.episodes > 0 then pct = Int(s.watched * 100 / s.episodes)
      item(line, { title: "Season " + s.number.ToStr(), ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl(s.poster), season: s.number, pct: pct })
    end for
    m.seasons.content = root
    m.seasons.visible = line.GetChildCount() > 0
    if m.seasons.visible then m.top.FindNode("rowLabel").text = "SEASONS" else m.top.FindNode("rowLabel").text = ""
  end if
  setButtons(buttons)
  placeSimilar()
  if m.top.visible then focusZone(m.zone)
end sub

' The Cast row, from one or more lists of people
sub fillCast(lists as object)
  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  for each people in lists
    if people <> invalid then
      for each c in people
        item(line, { title: c.name, ShortDescriptionLine1: c.role, HDPosterUrl: mediaUrl(c.photo), pid: orEmpty(c.id) })
      end for
    end if
  end for
  m.cast.content = root
  m.cast.visible = line.GetChildCount() > 0
end sub

' Who's in a show (its own row, under the seasons) or an episode (along the bottom, guest stars first).
' Servers before 0.73 don't know; then there's no row.
sub showCast(r as object)
  if not r.ok or r.data = invalid or r.data.cast = invalid then return
  fillCast([r.data.guests, r.data.cast])
  if m.top.args.kind = "show" then
    m.top.FindNode("castLabel").visible = m.cast.visible
  else if m.cast.visible then
    words = "CAST"
    if r.data.guests <> invalid and r.data.guests.Count() > 0 then words = "GUEST STARS AND CAST"
    m.top.FindNode("rowLabel").text = words
  end if
  placeSimilar()
end sub

' On an episode's page the extras row holds the rest of its season, starting on this one
sub showSeasonRow()
  eps = m.data.episodes
  if eps = invalid or eps.Count() < 2 then return
  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  at = 0
  for i = 0 to eps.Count() - 1
    e = eps[i]
    sub_ = "Episode " + e.number.ToStr()
    if e.progress <> invalid and e.progress.done = true then sub_ = sub_ + " · Watched"
    if e.id = m.data.id then at = i
    item(line, { title: e.title, ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl(e.still), sid: e.id.ToStr() })
  end for
  m.extras.content = root
  m.extras.jumpToRowItem = [0, at]
  m.extras.visible = true
  label = m.top.FindNode("extrasLabel")
  label.text = "SEASON " + m.data.season.ToStr()
  label.visible = true
end sub

sub showSimilar(r as object)
  if not r.ok or r.data = invalid or r.data.items = invalid then return
  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  for each x in r.data.items
    sub_ = ""
    if x.year <> invalid then sub_ = x.year.ToStr()
    if x.kind = "show" and x.episodes <> invalid then sub_ = sub_ + " · Show"
    pct = 0
    if x.progress <> invalid and x.progress.done <> true and x.progress.pct <> invalid then pct = x.progress.pct
    item(line, { title: x.title, ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl(x.poster), mkind: x.kind, sid: x.id.ToStr(), pct: pct })
  end for
  m.similar.content = root
  on = line.GetChildCount() > 0
  m.similar.visible = on
  m.top.FindNode("moreLabel").visible = on
  placeSimilar()
end sub

' The other movies in this one's series, with this one marked. The last tile opens them all together.
' Servers before 0.84 don't know; then there's no row.
sub showSeries(r as object)
  if not r.ok or r.data = invalid or r.data.collection = invalid then return
  c = r.data.collection
  m.seriesId = c.id.ToStr()
  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  at = 0
  for i = 0 to c.items.Count() - 1
    n = seriesTile(line, c.items[i])
    if n.lib = m.top.args.id then
      n.badge = "This one"
      n.badgeColor = theme().cyan
      at = i
    end if
  end for
  item(line, { title: "See them all", ShortDescriptionLine1: titlesText(c.items.Count()), HDPosterUrl: mediaUrl(c.poster), ext: "", lib: "", badge: "", badgeColor: "", pct: 0, ready: false })
  m.series.content = root
  m.series.jumpToRowItem = [0, at]
  m.series.visible = true
  label = m.top.FindNode("seriesLabel")
  label.text = UCase(c.title)
  label.visible = true
  placeSimilar()
end sub

sub onSeries()
  x = m.series.content.GetChild(0).GetChild(m.series.rowItemSelected[1])
  if x.lib = m.top.args.id or (x.lib = "" and x.ext = "") then
    go("ListScreen", { kind: "collection", id: m.seriesId })
  else if x.lib <> "" then
    ' Another movie takes this one's place, so Back still leaves
    go("DetailsScreen", { kind: "movie", id: x.lib }, true)
  else
    openSeriesTile(x)
  end if
end sub

sub listMade(_r as object)
end sub

' A show asks first: one of its seasons, or all of it
sub playlistButton()
  d = m.data
  kind = m.top.args.kind
  if kind <> "show" then
    title = d.title
    if kind = "episode" then title = d.show + " · S" + d.season.ToStr() + " · E" + d.number.ToStr()
    addToPlaylist(["kind", kind, "id", d.id], title)
    return
  end if
  names = []
  m.plSeasons = []
  for each s in d.seasonInfo
    names.Push("Season " + s.number.ToStr())
    m.plSeasons.Push(s.number)
  end for
  names.Push("The whole show")
  openPicker("ADD TO PLAYLIST", d.title, names, "onPlaylistSeason")
end sub

sub onPlaylistSeason()
  i = m.picker.selected
  closePicker()
  d = m.data
  if i >= m.plSeasons.Count() then
    addToPlaylist(["kind", "show", "id", d.id], d.title)
  else
    addToPlaylist(["kind", "season", "id", d.id, "season", m.plSeasons[i]], d.title + ", Season " + m.plSeasons[i].ToStr())
  end if
end sub

sub showExtras(r as object)
  if not r.ok or r.data = invalid or r.data.items = invalid then return
  root = CreateObject("roSGNode", "ContentNode")
  line = root.CreateChild("ContentNode")
  m.trailer = invalid
  m.youtube = invalid
  y = r.data.youtube
  if y <> invalid and GetInterface(y, "ifString") <> invalid and Len(y) >= 6 and Len(y) <= 20 then m.youtube = y
  for each x in r.data.items
    sub_ = x.label
    if x.season <> invalid and x.season > 0 then sub_ = sub_ + " · Season " + x.season.ToStr()
    item(line, { title: x.title, ShortDescriptionLine1: sub_, HDPosterUrl: mediaUrl("/api/play/extra/" + x.id + "/thumb?t=20"), sid: x.id })
    if m.trailer = invalid and x.type = "trailer" then m.trailer = x.id
  end for
  m.extras.content = root
  ' The preview behind the page: only from a trailer file, and only if this person wants it
  wants = true
  if GetInterface(r.data.previews, "ifBoolean") <> invalid then wants = r.data.previews
  if m.top.args.kind <> "movie" then wants = false ' shows only play theirs from the Trailer button
  m.wantsPreview = wants
  m.trailarr = (GetInterface(r.data.trailarr, "ifBoolean") <> invalid and r.data.trailarr = true)
  if m.trailer <> invalid and wants then
    askPreviewPlan()
  else if wants and m.trailarr and m.taAsks = 0 then
    ' In Radarr/Sonarr with Trailarr: Trailarr gets the trailer file, then it plays behind the page
    askTrailarr()
  else if m.youtube <> invalid and wants and m.ytState = "" and not m.trailarr then
    ' No trailer file: the server starts fetching the YouTube one now, so it's ready for a preview (and the Trailer button)
    m.ytAsks = 0
    askYoutube()
  end if
  on = line.GetChildCount() > 0
  m.extras.visible = on
  m.top.FindNode("extrasLabel").visible = on
  if m.lastButtons <> invalid then setButtons(m.lastButtons)
  placeSimilar()
end sub

sub onExtra()
  x = m.extras.content.GetChild(0).GetChild(m.extras.rowItemSelected[1])
  if m.top.args.kind = "episode" then
    ' Another episode takes this one's place, so Back still leaves
    if x.sid <> idText(m.top.args.id) then go("DetailsScreen", { kind: "episode", id: x.sid }, true)
    return
  end if
  go("PlayerScreen", { kind: "extra", id: x.sid, from: 0 })
end sub

' Trailers and extras sit just under whichever row the page has (cast is shorter than seasons),
' and More like this under them
sub placeSimilar()
  r = row()
  y = 640
  if m.top.args.kind = "episode" then y = 606
  if r.visible then y = r.translation[1] + r.itemSize[1] + 24
  if m.top.args.kind = "show" and m.cast.visible then
    m.top.FindNode("castLabel").translation = [140, y]
    m.cast.translation = [132, y + 34]
    y = y + 34 + m.cast.itemSize[1] + 24
  end if
  if m.series.visible then
    m.top.FindNode("seriesLabel").translation = [140, y]
    m.series.translation = [132, y + 34]
    y = y + 34 + m.series.itemSize[1] + 24
  end if
  if m.extras.visible then
    m.top.FindNode("extrasLabel").translation = [140, y]
    m.extras.translation = [132, y + 34]
    y = y + 34 + m.extras.itemSize[1] + 24
  end if
  m.top.FindNode("moreLabel").translation = [140, y]
  m.similar.translation = [132, y + 34]
end sub

' Someone in the cast: everything else they're in
sub onPerson()
  x = m.cast.content.GetChild(0).GetChild(m.cast.rowItemSelected[1])
  if x.pid <> "" then go("PersonScreen", { id: x.pid })
end sub

sub onSimilar()
  x = m.similar.content.GetChild(0).GetChild(m.similar.rowItemSelected[1])
  go("DetailsScreen", { kind: x.mkind, id: x.sid })
end sub

function plural(n as integer) as string
  if n = 1 then return ""
  return "s"
end function

sub showProgress(pct as integer, text as string)
  m.top.FindNode("track").visible = true
  fill = m.top.FindNode("fill")
  fill.visible = true
  fill.width = Int(420 * pct / 100)
  m.top.FindNode("progress").text = text
end sub

' "Plex", "Jellyfin" or "Plex and Jellyfin": where else this title is on a watchlist
function otherLists() as string
  names = []
  for each x in m.data.watchlist.sources
    if x = "plex" then names.Push("Plex") else names.Push("Jellyfin")
  end for
  return names.Join(" and ")
end function

sub toggleWatchlist()
  if m.saving = true then return
  w = m.data.watchlist
  other = otherLists()
  if w.id = invalid and other <> "" then
    showToast("It's on your " + other + " watchlist", "Take it off in " + other + ", and it leaves your Watchlist here too.")
    return
  end if
  m.saving = true
  if w.id <> invalid then
    apiCall("wlRemove", "POST", "/api/tv/list/" + idText(w.id) + "/remove")
  else
    apiCall("wlAdd", "POST", "/api/tv/list", keepCase(["type", m.top.args.kind, "extId", w.extId]))
  end if
end sub

sub onWatchlist(added as boolean, r as object)
  m.saving = false
  if not r.ok then
    showToast("Couldn't change your Watchlist", errorText(r))
    return
  end if
  if added then
    showToast("Added to your Watchlist", m.data.title)
    m.data.watchlist.id = r.data.request.id
  else
    note = m.data.title
    if otherLists() <> "" then note = "It's still on your " + otherLists() + " watchlist, so it keeps showing there."
    showToast("Removed from your Watchlist", note)
    m.data.watchlist.id = invalid
  end if
  if m.lastButtons <> invalid then setButtons(m.lastButtons)
end sub

sub runAction(a as object)
  if a.yt = true then
    playYoutube()
  else if a.watchlist = true then
    toggleWatchlist()
  else if a.mark = true then
    apiCall("mark", "POST", "/api/tv/progress/mark", keepCase(a.body))
  else if a.watchedMenu = true then
    watchedMenu()
  else if a.rate = true then
    openStars()
  else if a.playlist = true then
    playlistButton()
  else if a.together = true then
    if not waitingFor("tgWho") and not waitingFor("tgMake") then apiCall("tgWho", "GET", "/api/tv/together")
  else if a.subs = true then
    pickSubs()
  else if a.releases = true then
    openReleases()
  else if a.season <> invalid then
    showId = m.top.args.id
    if m.top.args.kind = "episode" then showId = m.data.seriesId.ToStr()
    go("SeasonScreen", { showId: showId, season: a.season })
  else
    go("PlayerScreen", { kind: a.kind, id: a.id, from: a.from })
  end if
end sub

' ---------- Star ratings ----------

sub openStars()
  if m.starBox <> invalid or m.rating = true then return
  stopPreview()
  p = m.top.CreateChild("StarPicker")
  p.title = m.data.title
  p.stars = Int(m.data.stars)
  p.ObserveField("picked", "onStars")
  p.ObserveField("closed", "closeStars")
  m.starBox = p
  p.takeFocus = true
end sub

sub closeStars()
  if m.starBox = invalid then return
  m.top.RemoveChild(m.starBox)
  m.starBox = invalid
  focusZone("buttons")
end sub

sub onStars()
  n = m.starBox.picked
  closeStars()
  if n = Int(m.data.stars) then return
  m.rating = true
  apiCall("rate", "POST", "/api/tv/" + m.top.args.kind + "/" + idText(m.top.args.id) + "/rate", { stars: n })
end sub

sub onRated(r as object)
  m.rating = false
  if not r.ok then
    showToast("Couldn't save your rating", errorText(r))
    return
  end if
  n = Int(r.data.stars)
  m.data.stars = n
  if n >= 4 and r.data.rated = 1 then
    showToast("Your first rating", "Picked for you, on Home, gets better the more you rate.")
  else if n > 0 then
    showToast("You gave it " + n.ToStr() + " star" + plural(n), m.data.title)
  else
    showToast("Rating removed", m.data.title)
  end if
  if m.lastButtons <> invalid then setButtons(m.lastButtons)
end sub

' ---------- Watch together: who to ask, where to start, then the player, which waits for them ----------

sub askTogether(r as object)
  if not r.ok then
    showToast("Couldn't open that", errorText(r))
    return
  end if
  m.tgFriends = r.data.friends
  names = []
  for each f in m.tgFriends
    names.Push(f.name)
  end for
  if names.Count() > 0 then names.Push("Just show me a code") else names.Push("Show me a code")
  openPicker("WATCH TOGETHER", "Who do you want to ask?", names, "onTogetherWho")
end sub

sub onTogetherWho()
  i = m.picker.selected
  closePicker()
  m.tgInvite = []
  if i < m.tgFriends.Count() then m.tgInvite.Push(m.tgFriends[i].id)
  p = m.data.progress
  if p <> invalid and p.done <> true and p.pos > 30 then
    openPicker("WATCH TOGETHER", "Where do you want to start?", ["From " + clockText(p.pos), "From the start"], "onTogetherFrom")
  else
    makeTogether(0)
  end if
end sub

sub onTogetherFrom()
  i = m.picker.selected
  closePicker()
  if i = 0 then makeTogether(m.data.progress.pos) else makeTogether(0)
end sub

sub makeTogether(at as dynamic)
  apiCall("tgMake", "POST", "/api/tv/together", { kind: m.top.args.kind, id: m.top.args.id, pos: at, invite: m.tgInvite })
end sub

sub openTogether(r as object)
  if not r.ok then
    showToast("Couldn't start that", errorText(r))
    return
  end if
  if r.data.failed.Count() > 0 then showToast(r.data.failed[0])
  go("PlayerScreen", { kind: m.top.args.kind, id: m.top.args.id, from: -1, together: r.data.code })
end sub

' Find releases for this title, or for just this episode
sub openReleases()
  if m.top.args.kind = "episode" then
    go("ReleasesScreen", { kind: "show", id: m.data.seriesId.ToStr(), season: m.data.season, ep: m.data.id })
  else
    go("ReleasesScreen", { kind: m.top.args.kind, id: m.top.args.id })
  end if
end sub

sub onSeason()
  s = m.seasons.content.GetChild(0).GetChild(m.seasons.rowItemSelected[1])
  go("SeasonScreen", { showId: m.top.args.id, season: s.season })
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  ' * : Find releases, like on your Watchlist (or why it isn't there)
  if key = "options" and m.data <> invalid then
    if m.global.canReleases = true then
      openReleases()
      return true
    else if m.global.releasesWhy <> invalid and m.global.releasesWhy <> "" then
      showToast("Find releases isn't available here", m.global.releasesWhy)
      return true
    end if
  end if
  if m.zone = "buttons" then
    if key = "left" and m.btnIndex > 0 then
      m.btnIndex = m.btnIndex - 1
      paintButtons()
      return true
    else if key = "right" and m.btnIndex < m.btns.Count() - 1 then
      m.btnIndex = m.btnIndex + 1
      paintButtons()
      return true
    else if key = "OK" and m.actions.Count() > 0 then
      m.btns[m.btnIndex].pressed = true
      runAction(m.actions[m.btnIndex])
      return true
    else if key = "down" then
      stepZone(1)
      return true
    end if
    return key = "left" ' up and right: the now-playing card, when it's there
  end if
  if key = "up" then
    stepZone(-1)
    return true
  else if key = "down" then
    stepZone(1)
    return true
  end if
  return false
end function

' ---------- Subtitles: which the file has, and which this TV turns on ----------

' The languages to offer (each once, forced-only tracks left out)
function subLangs() as object
  out = []
  seen = {}
  if m.subs = invalid or m.subs.tracks = invalid then return out
  for each t in m.subs.tracks
    if t.forced <> true and not seen.DoesExist(t.language) then
      seen[t.language] = true
      name = t.label
      ' "English · SDH" and the like: the language name is enough here
      cut = Instr(1, name, " ·")
      if cut > 0 then name = Left(name, cut - 1)
      out.Push({ lang: t.language, name: name })
    end if
  end for
  return out
end function

function subsText() as string
  if m.subs = invalid then return "Subtitles"
  langs = subLangs()
  if langs.Count() = 0 then return "No subtitles"
  p = subsPref()
  if p = "off" then return "Subtitles off"
  for each l in langs
    if l.lang = p then return "Subtitles: " + l.name
  end for
  if langs.Count() = 1 then return "Subtitles: " + langs[0].name
  return "Subtitles: " + langs.Count().ToStr()
end function

sub pickSubs()
  langs = subLangs()
  if m.subs = invalid then return
  if langs.Count() = 0 then
    note = "This file has no subtitles, inside it or next to it."
    if m.subs.note <> invalid and m.subs.note <> "" then note = m.subs.note
    showToast("No subtitles", note)
    return
  end if
  m.subChoices = ["", "off"]
  names = ["Use the TV's caption setting", "Off"]
  for each l in langs
    if m.subChoices.Count() < 8 then
      m.subChoices.Push(l.lang)
      names.Push(l.name)
    end if
  end for
  cur = 0
  for i = 0 to m.subChoices.Count() - 1
    if m.subChoices[i] = subsPref() then cur = i
  end for
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.kicker = "SUBTITLES"
  title = m.data.title
  if m.subs.from <> invalid then title = title + " (" + m.subs.from + ")"
  d.title = title
  d.stacked = true
  d.current = cur
  d.buttons = names
  d.ObserveField("buttonSelected", "onSubsPicked")
  d.ObserveField("closed", "closeSubs")
  m.dialog = d
  d.SetFocus(true)
end sub

sub onSubsPicked()
  regSet("subs", m.subChoices[m.dialog.buttonSelected])
  closeSubs()
  setButtons(m.lastButtons)
end sub

sub closeSubs()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  focusZone("buttons")
end sub

' ---------- Mark watched / unwatched for a show: the next episode, a season, or all of it ----------

sub watchedMenu()
  d = m.data
  if d = invalid or d.episodes.Count() = 0 then return
  m.markOpts = []
  names = []
  for each e in d.episodes
    if e.id = d.next then
      names.Push("S" + e.season.ToStr() + " · E" + e.number.ToStr() + ": mark watched")
      m.markOpts.Push(["kind", "episode", "id", e.id, "watched", true])
    end if
  end for
  for each si in d.seasonInfo
    done = si.watched = si.episodes
    word = "watched"
    if done then word = "unwatched"
    names.Push("Season " + si.number.ToStr() + ": mark " + word)
    m.markOpts.Push(["kind", "season", "id", d.id, "season", si.number, "watched", not done])
    if names.Count() >= 7 then exit for
  end for
  allDone = true
  for each si in d.seasonInfo
    if si.watched <> si.episodes then allDone = false
  end for
  word = "watched"
  if allDone then word = "unwatched"
  names.Push("Whole show: mark " + word)
  m.markOpts.Push(["kind", "show", "id", d.id, "watched", not allDone])
  dlg = m.top.CreateChild("SbDialog")
  paintAccent(dlg)
  dlg.kicker = "MARK AS WATCHED"
  dlg.title = d.title
  dlg.stacked = true
  dlg.buttons = names
  dlg.ObserveField("buttonSelected", "onMarkPicked")
  dlg.ObserveField("closed", "closeSubs")
  m.dialog = dlg
  dlg.SetFocus(true)
end sub

sub onMarkPicked()
  body = m.markOpts[m.dialog.buttonSelected]
  closeSubs()
  apiCall("mark", "POST", "/api/tv/progress/mark", keepCase(body))
end sub
