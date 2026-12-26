' Talking to SignalBox and moving between screens. Every screen that includes this defines handleApi(id, result).

' Calls SignalBox's TV API in the background. The answer arrives in handleApi(id, result) of the calling screen.
function apiCall(id as string, method as string, path as string, body = invalid as dynamic) as object
  if m.tasks = invalid then m.tasks = {}
  task = CreateObject("roSGNode", "ApiTask")
  task.request = { id: id, method: method, path: path, body: body, profile: m.global.profileId }
  task.ObserveField("response", "onApiResponse")
  m.tasks[id] = task
  task.control = "RUN"
  return task
end function

' Still waiting for the answer to this one? Then a second OK shouldn't ask again.
function waitingFor(id as string) as boolean
  return m.tasks <> invalid and m.tasks.DoesExist(id)
end function

sub onApiResponse(event as object)
  r = event.GetData()
  if m.tasks <> invalid and m.tasks.DoesExist(r.id) then m.tasks.Delete(r.id)
  handleApi(r.id, r)
end sub

sub showToast(text as string, sub_ = "" as string, alert = "" as string)
  m.global.toast = { text: text, sub: sub_, alert: alert, at: CreateObject("roDateTime").AsSeconds() }
end sub

sub go(dest as string, args = {} as object, replace = false as boolean)
  m.top.nav = { dest: dest, args: args, replace: replace }
end sub

function errorText(r as object) as string
  ' The TV's fonts have no arrow, so "Settings → TVs" from the server reads "Settings > TVs"
  if r.data <> invalid and r.data.error <> invalid then return r.data.error.Replace("→", ">")
  if r.error <> "" then return r.error
  return "Something went wrong (" + r.status.ToStr() + ")"
end function

' Something just loaded: may this page take the focus for it? Not under another page, not once it's gone,
' and not while they're in the menu.
function mayFocus() as boolean
  return m.top.visible and m.top.GetParent() <> invalid and m.global.menuOpen <> true
end function
