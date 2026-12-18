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
  i = 0
  while i < hosts.Count()
    batch = {}
    j = 0
    while j < 32 and i < hosts.Count()
      x = CreateObject("roUrlTransfer")
      addr = "http://" + hosts[i] + ":" + m.top.port
      x.SetUrl(addr + "/healthz")
      x.SetMessagePort(port)
      x.AddHeader("Accept", "application/json")
      if x.AsyncGetToString() then batch[x.GetIdentity().ToStr()] = { xfer: x, address: addr }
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
            if d <> invalid and d.app = "signalbox" then found.Push({ address: batch[id].address, version: d.version })
          end if
          batch.Delete(id)
        end if
      end if
    end while
    for each id in batch
      batch[id].xfer.AsyncCancel()
    end for
  end while
  m.top.found = found
  m.top.done = true
end sub
