sub init()
  m.top.functionName = "scan"
end sub

' Every SignalBox that answers on the TV's own network (the /24 around each of its addresses).
' 32 at a time, 2.5 seconds per batch, so a whole network takes about 20 seconds at worst.
sub scan()
  found = []
  seen = {}
  di = CreateObject("roDeviceInfo")
  ips = di.GetIPAddrs()
  bases = []
  for each k in ips
    parts = ips[k].Split(".")
    if parts.Count() = 4 then
      b = parts[0] + "." + parts[1] + "." + parts[2] + "."
      if not seen.DoesExist(b) then
        seen[b] = true
        bases.Push({ base: b, own: parts[3].ToInt() })
      end if
    end if
  end for
  hosts = []
  for each b in bases
    for i = 1 to 254
      if i <> b.own then hosts.Push(b.base + i.ToStr())
    end for
  end for
  port = CreateObject("roMessagePort")
  ' The server this TV used before goes first: it may sit on another network or port
  reg = CreateObject("roRegistrySection", "signalbox")
  if reg.Exists("lastServer") then
    last = reg.Read("lastServer")
    if last <> "" then
      x = CreateObject("roUrlTransfer")
      x.SetUrl(last + "/healthz")
      if Left(LCase(last), 6) = "https:" then x.SetCertificatesFile("common:/certs/ca-bundle.crt")
      x.SetMessagePort(port)
      if x.AsyncGetToString() then
        msg = Wait(3000, port)
        if type(msg) = "roUrlEvent" and msg.GetResponseCode() = 200 then
          d = ParseJson(msg.GetString())
          if isSignalBox(d) then
            found.Push({ address: last, version: d.version })
            seen[last] = true
          end if
        else
          x.AsyncCancel()
        end if
      end if
    end if
  end if
  i = 0
  retries = 0
  while i < hosts.Count()
    batch = {}
    j = 0
    while j < 32 and i < hosts.Count()
      x = CreateObject("roUrlTransfer")
      addr = "http://" + hosts[i] + ":" + m.top.port
      x.SetUrl(addr + "/healthz")
      x.SetMessagePort(port)
      x.AddHeader("Accept", "application/json")
      if x.AsyncGetToString() then
        batch[x.GetIdentity().ToStr()] = { xfer: x, address: addr }
      else if retries < 254 then
        ' The TV ran out of connections for now: try this address again at the end
        hosts.Push(hosts[i])
        retries = retries + 1
      end if
      i = i + 1
      j = j + 1
    end while
    deadline = CreateObject("roTimespan")
    while batch.Count() > 0 and deadline.TotalMilliseconds() < 2500
      msg = Wait(2600 - deadline.TotalMilliseconds(), port)
      if type(msg) = "roUrlEvent" then
        id = msg.GetSourceIdentity().ToStr()
        if batch.DoesExist(id) then
          if msg.GetResponseCode() = 200 then
            d = ParseJson(msg.GetString())
            if isSignalBox(d) and not seen.DoesExist(batch[id].address) then found.Push({ address: batch[id].address, version: d.version })
          end if
          batch.Delete(id)
        end if
      end if
    end while
    for each id in batch
      batch[id].xfer.AsyncCancel()
    end for
  end while
  nets = []
  for each b in bases
    nets.Push(b.base + "x")
  end for
  m.top.networks = nets.Join(", ")
  print "SignalBox: looked on "; m.top.networks; " port "; m.top.port; ", found "; found.Count()
  m.top.found = found
  m.top.done = true
end sub

' Servers from 0.34 say app: "signalbox". Older ones answer { ok: true, version: "0.x.y" },
' so take that too; the setup screen checks the address again before using it.
function isSignalBox(d as dynamic) as boolean
  if d = invalid or type(d) <> "roAssociativeArray" then return false
  if d.app = "signalbox" then return true
  if d.ok <> true then return false
  v = d.version
  if GetInterface(v, "ifString") = invalid then return false
  return v.Split(".").Count() = 3
end function
