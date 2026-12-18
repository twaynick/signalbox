sub init()
  m.top.FindNode("title").font = fnt("bold", 64)
  m.top.FindNode("hint").font = fnt("regular", 28)
  m.top.FindNode("status").font = fnt("regular", 30)
  m.top.FindNode("tip").font = fnt("regular", 22)
  m.keyboard = m.top.FindNode("keyboard")
  m.keyboard.ObserveField("text", "onText")
  ' Dark keys to match the rest of the app (the stock keyboard is bright blue)
  t = theme()
  m.keyboard.keyColor = t.text
  m.keyboard.focusedKeyColor = t.bg
  m.keyboard.focusBitmapUri = accentImg("btn_focus")
  ' No picture behind the keys: a 9-patch there was drawn at its own small size, a stray box in the middle
  m.keyboard.keyboardBitmapUri = "pkg:/images/clear.png"
  if m.keyboard.HasField("showTextEditBox") then m.keyboard.showTextEditBox = false
  box_ = m.keyboard.textEditBox
  if box_ <> invalid then box_.visible = false
  m.fieldText = m.top.FindNode("fieldText")
  m.fieldText.font = fnt("semibold", 36)
  showField()
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("itemSelected", "onSelect")
  m.wait = m.top.FindNode("wait")
  m.wait.ObserveField("fire", "search")
end sub

sub onTakeFocus()
  if m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 and m.inGrid = true then
    m.grid.SetFocus(true)
  else
    m.keyboard.SetFocus(true)
  end if
end sub
sub onResumed()
end sub
sub onLeaving()
  m.wait.control = "stop"
end sub

sub showField()
  t = theme()
  if m.keyboard.text = "" then
    m.fieldText.text = "Movie or show"
    m.fieldText.color = t.muted
  else
    m.fieldText.text = m.keyboard.text + "_"
    m.fieldText.color = t.white
  end if
end sub

sub onText()
  showField()
  m.wait.control = "stop"
  m.wait.control = "start"
end sub

sub search()
  term = m.keyboard.text.Trim()
  if Len(term) < 2 then
    m.grid.content = invalid
    m.top.FindNode("status").text = ""
    m.top.FindNode("hint").visible = true
    return
  end if
  m.top.FindNode("hint").visible = false
  m.top.FindNode("status").text = "Searching…"
  m.term = term
  apiCall("search", "GET", "/api/tv/search?term=" + term.EncodeUriComponent())
end sub

sub handleApi(id as string, r as object)
  status = m.top.FindNode("status")
  if id = "search" then
    if not r.ok then
      status.text = errorText(r)
      return
    end if
    root = CreateObject("roSGNode", "ContentNode")
    for each x in r.data.results
      have = x.libraryId <> invalid and (x.type = "show" or x.hasFile = true)
      sub_ = "Movie"
      if x.type = "show" then sub_ = "Show"
      if x.year <> invalid then sub_ = x.year.ToStr() + " · " + sub_
      badge = ""
      badgeColor = theme().green
      if have then badge = "Watch"
      if not have and x.libraryId <> invalid then
        badge = "Tracked"
        badgeColor = theme().amber
      end if
      lib = ""
      if x.libraryId <> invalid then lib = x.libraryId.ToStr()
      item(root, { title: x.title, HDPosterUrl: mediaUrl(x.poster), ShortDescriptionLine1: sub_, mkind: x.type, ext: x.extId.ToStr(), lib: lib, have: have, badge: badge, badgeColor: badgeColor, pct: 0 })
    end for
    m.grid.content = root
    if root.GetChildCount() = 0 then
      status.text = "Nothing found for " + Chr(34) + m.term + Chr(34) + "."
    else
      status.text = ""
    end if
  else if id = "add" then
    if not r.ok then
      showToast("Couldn't add it", errorText(r))
      return
    end if
    req = r.data.request
    if r.data.already = true then
      showToast(req.title + " is already on your list", "")
    else if req.status = "pending" then
      showToast("Added " + req.title, "Waiting for the admin's OK. Follow it in My list.")
    else
      showToast("Added " + req.title, "It's on its way. Follow it in My list.")
    end if
  end if
end sub

sub onSelect()
  x = m.grid.content.GetChild(m.grid.itemSelected)
  if x.have then
    go("DetailsScreen", { kind: x.mkind, id: x.lib })
    return
  end if
  m.pick = x
  d = m.top.CreateChild("SbDialog")
  paintAccent(d)
  d.title = x.title
  d.message = "SignalBox will find it and download it, and you'll see how it's going in My list."
  d.buttons = ["Add to my list", "Cancel"]
  d.ObserveField("buttonSelected", "onDialog")
  d.ObserveField("closed", "onDialogClosed")
  m.dialog = d
  d.SetFocus(true)
end sub

sub onDialog()
  choice = m.dialog.buttonSelected
  closeDialog()
  if choice = 0 then apiCall("add", "POST", "/api/tv/list", keepCase(["type", m.pick.mkind, "extId", m.pick.ext.ToInt()]))
end sub

sub onDialogClosed()
  closeDialog()
end sub

sub closeDialog()
  if m.dialog = invalid then return
  m.top.RemoveChild(m.dialog)
  m.dialog = invalid
  m.grid.SetFocus(true)
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return false
  if key = "right" and m.keyboard.IsInFocusChain() and m.grid.content <> invalid and m.grid.content.GetChildCount() > 0 then
    m.inGrid = true
    m.grid.SetFocus(true)
    return true
  end if
  if key = "left" and m.grid.HasFocus() then
    m.inGrid = false
    m.keyboard.SetFocus(true)
    return true
  end if
  return false
end function
