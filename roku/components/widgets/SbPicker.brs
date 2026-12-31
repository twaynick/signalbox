sub init()
  m.top.FindNode("openAnim").control = "start"
  m.top.FindNode("kickerLabel").font = fnt("mono", 24)
  m.top.FindNode("titleLabel").font = fnt("bold", 44)
  m.list = m.top.FindNode("list")
  m.list.ObserveField("itemSelected", "onPick")
end sub

sub layout()
  m.top.FindNode("kickerLabel").text = m.top.kicker
  m.top.FindNode("titleLabel").text = m.top.title
  root = CreateObject("roSGNode", "ContentNode")
  n = 0
  if m.top.items <> invalid then
    for each t in m.top.items
      v = ""
      if GetInterface(t, "ifAssociativeArray") <> invalid then
        v = t.value
        t = t.title
      end if
      item(root, { title: t, value: v, w: 944, pad: 28, big: true, now: false })
      n = n + 1
    end for
  end if
  m.list.content = root
  ' The box fits the list, up to 8 rows
  rows = n
  if rows > 8 then rows = 8
  if rows < 1 then rows = 1
  h = 170 + rows * 80 + 48
  m.top.FindNode("card").height = h
  m.top.FindNode("ring").height = h
  m.top.FindNode("box").translation = [460, Int((1080 - h) / 2)]
  if m.top.current >= 0 and m.top.current < n then m.list.jumpToItem = m.top.current
end sub

sub onTakeFocus()
  m.list.SetFocus(true)
end sub

sub onPick()
  m.top.selected = m.list.itemSelected
end sub

function onKeyEvent(key as string, press as boolean) as boolean
  if not press then return true
  if key = "back" then m.top.closed = true
  ' Every key stops here while the list is up
  return true
end function
