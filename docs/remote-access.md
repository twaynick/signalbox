# Remote access

At home, you open SignalBox at `http://<server-ip>:1111`. To use it when you're out, you can put it behind a reverse proxy with HTTPS (Caddy, Nginx Proxy Manager, Traefik and so on), or connect to your home network with a VPN like WireGuard or Tailscale.

> Please don't forward port 1111 straight to the internet. Without HTTPS, passwords and cookies travel unencrypted.

If SignalBox can be reached from the internet, I'd also turn on [two-factor sign-in](/docs/two-factor/) for your account. Then someone who gets hold of your password still can't get in with it.

## Behind a reverse proxy

1. Point the proxy at `http://<server-ip>:1111`.
2. Add `SB_TRUST_PROXY=1` to the SignalBox container's environment. SignalBox then takes the visitor's real address from the proxy, which it needs for password lockouts, and marks its cookie `Secure` over HTTPS. Only set this if nobody can reach the port without going through the proxy.
3. Make sure the proxy lets **WebSockets** through and doesn't change the **Host** header. The built-in Proxmox terminal needs both to connect.

### Caddy

Caddy already does both of those things, so you only need this:

```
signalbox.example.com {
    reverse_proxy 192.168.1.130:1111
}
```

Don't add a `header_up Host …` line, because it stops the terminal from connecting.

### Nginx Proxy Manager

Add a proxy host for `signalbox.example.com` that points to `http`, `192.168.1.130`, port `1111`. Turn on **Websockets Support** and **Block Common Exploits**, then get a certificate on the SSL tab.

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

SignalBox itself talks to your services over your home network, so everything inside it works no matter where you are. The **Open** links on the dashboard, and ones like **Open in Radarr** in menus, are different. They open in your browser, so your phone has to be able to reach the address.

To make those work, give each service a **Remote address** in **Settings → Services**, like `https://sonarr.example.com`. SignalBox uses it for the Open links when you're outside your network, and the LAN address when you're at home.

## TVs and QR codes

A Roku's QR code points to the address the TV uses for SignalBox, which is usually a LAN IP. If you want phones to open your HTTPS name instead, set `SB_PUBLIC_URL=https://signalbox.example.com`.
