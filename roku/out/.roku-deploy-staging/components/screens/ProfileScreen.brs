sub init()
  m.top.FindNode("title").font = fnt("bold", 72)
  m.top.FindNode("hint").font = fnt("regular", 28)
  m.grid = m.top.FindNode("grid")
  m.grid.ObserveField("itemSelected", "onPick")
end sub

sub onTakeFocus()
  if m.grid.content = invalid then build(m.top.args.profiles)
  m.grid.SetFocus(true)
end sub
sub onResumed()
end sub
sub onLeaving()
end sub

sub build(profiles as dynamic)
  root = CreateObject("roSGNode", "ContentNode")
  if profiles = invalid then profiles = []
  for each p in profiles
    item(root, { title: p.name, pid: p.id.ToStr(), color: hexColor(p.color) })
  end for
  n = profiles.Count()
  if n > 6 then n = 6
  if n < 1 then n = 1
  ' Center the row
  m.grid.numColumns = n
  m.grid.translation = [(1920 - (n * 220 + (n - 1) * 60)) / 2, 440]
  m.grid.content = root
end sub

sub onPick()
  p = m.grid.content.GetChild(m.grid.itemSelected)
  m.global.profileId = p.pid
  m.global.profileName = p.title
  go("home")
end sub

sub handleApi(id as string, r as object)
end sub
