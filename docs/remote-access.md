# Remote access

At home you can just open `http://<server-ip>:1111`. For when you're out, you've got two good options: put SignalBox behind a reverse proxy with HTTPS (Caddy, Nginx Proxy Manager, Traefik and so on), or connect back to your home network with a VPN like WireGuard or Tailscale.

> Please don't forward port 1111 straight to the internet. Without HTTPS, passwords and cookies travel unencrypted.

If people can reach SignalBox from the internet, turn on [two-factor sign-in](/docs/two-factor/) for your account too, so a leaked password isn't enough.

## Behind a reverse proxy

There are three things to get right:

1. Point the proxy at `http://<server-ip>:1111`.
2. Add `SB_TRUST_PROXY=1` to the SignalBox container's environment. That tells SignalBox to use the real visitor's address from the proxy (it matters for password lockouts) and to mark its cookie `Secure` over HTTPS. Only set it if the port can't be reached without going through the proxy.
3. Make sure the proxy passes **WebSockets** through and leaves the original **Host** header alone. The built-in Proxmox terminal won't connect without both.

### Caddy

Caddy already handles WebSockets and keeps the Host header, so this is all you need:

```
signalbox.example.com {
    reverse_proxy 192.168.1.130:1111
}
```

Don't add a `header_up Host …` line. It'll stop the terminal from connecting.

### Nginx Proxy Manager

Add a proxy host for `signalbox.example.com` pointing to `http`, `192.168.1.130`, port `1111`. Switch on **Websockets Support** and **Block Common Exploits**, then grab a certificate on the SSL tab.

### Nginx

```
location / {
    proxy_pass http://192.168.1.130:1111;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
}
```

## Opening your other services while you're out

SignalBox always talks to your services over your home network, so that part keeps working wherever you are. The catch is the **Open** links on the dashboard (and things like **Open in Radarr** in menus). Those open in your browser, so they need an address your phone can actually reach.

For that, give each service a **Remote address** in **Settings → Services**, like `https://sonarr.example.com`. When you open SignalBox from outside your network, the Open links use the remote address. At home they keep using the LAN one.

## TVs and QR codes

When a Roku shows its QR code, the code points at whatever address the TV used to reach SignalBox, which is usually a LAN IP. If you'd rather phones open your HTTPS name, set `SB_PUBLIC_URL=https://signalbox.example.com`.
