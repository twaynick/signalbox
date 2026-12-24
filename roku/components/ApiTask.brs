sub init()
  m.top.functionName = "doRequest"
end sub

sub doRequest()
  req = m.top.request
  result = { id: req.id, ok: false, status: 0, data: invalid, error: "", ms: 0, at: 0 }
  clock = CreateObject("roTimespan") ' how long it took, for watching together
  server = m.global.server
  if req.server <> invalid then server = req.server
  xfer = CreateObject("roUrlTransfer")
  xfer.SetUrl(server + req.path)
  if Left(server, 5) = "https" then
    xfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
  end if
  xfer.EnableEncodings(true)
  xfer.RetainBodyOnError(true)
  xfer.AddHeader("Accept", "application/json")
  xfer.AddHeader("X-SignalBox", "1")
  if m.global.token <> invalid and m.global.token <> "" then xfer.AddHeader("Authorization", "Bearer " + m.global.token)
  ' The profile when the request was made: by now a shared TV may be back at Who's watching
  if req.profile <> invalid and req.profile <> "" then xfer.AddHeader("X-SignalBox-Profile", req.profile)
  port = CreateObject("roMessagePort")
  xfer.SetMessagePort(port)
  if req.method = "POST" then
    xfer.AddHeader("Content-Type", "application/json")
    xfer.SetRequest("POST")
    body = req.body
    if body = invalid then body = {}
    started = xfer.AsyncPostFromString(FormatJson(body))
  else
    started = xfer.AsyncGetToString()
  end if
  if not started then
    result.error = "Couldn't start the request"
    m.top.response = result
    return
  end if
  msg = Wait(20000, port)
  result.ms = clock.TotalMilliseconds()
  result.at = nowMs()
  if type(msg) = "roUrlEvent" then
    result.status = msg.GetResponseCode()
    text = msg.GetString()
    if text <> invalid and text <> "" then result.data = ParseJson(text)
    result.ok = result.status >= 200 and result.status < 300
    if result.status < 0 then result.error = "Can't reach SignalBox (" + msg.GetFailureReason() + ")"
  else
    xfer.AsyncCancel()
    result.error = "SignalBox didn't answer in time"
  end if
  m.top.response = result
end sub
