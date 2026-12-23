# Two-factor sign-in

With two-factor sign-in on, your password isn't enough to get into your account. After it, SignalBox asks for a 6-digit code from an app on your phone. If you open SignalBox from outside your home, I'd turn this on, at least for the admins.

It's off until you turn it on, and everyone decides for their own account.

## Turn it on

You need an authenticator app. Any of the usual ones will do: Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden, or the Passwords app that comes with an iPhone.

1. Go to **Account → Two-factor sign-in** and press **Turn on**. Type your password.
2. Scan the QR code with the app. If you're on the phone that has the app, press **Open in my app** instead, or copy the key and add it by hand.
3. Type the code the app shows.
4. Save the 10 recovery codes. They're only shown this once.

Browsers and TVs where you're signed in already stay signed in. A new one asks for a code when you sign in, and then not again for as long as you keep using it.

## Recovery codes

A recovery code gets you in when you don't have your phone. On the page that asks for the code, press **Use a recovery code**. Each one works once.

Keep them somewhere that isn't your phone, like a password manager you can open on your computer, or on paper. Running low? **Account → Two-factor sign-in → New recovery codes** gives you 10 more, and the old ones stop working.

## Getting a new phone

If your authenticator app moves its codes to the new phone, there's nothing to do. If it doesn't, turn two-factor sign-in off and on again while you still have the old phone, and scan the new QR code.

## On a TV

Scanning the TV's QR code, or typing its code into SignalBox, works the same as before. You've already signed in on your phone by then.

**Sign in on the TV** asks for your 6-digit code after the password. On a Roku that needs the 0.88 app or newer. An older one tells you to update it or link with the code instead.

## Lost your phone and your recovery codes?

An admin can help: **Settings → People → Turn off two-factor**. After that you sign in with just your password, and can turn it on again with the new phone.

If you're the only admin, you can do it from the server:

```sh
docker exec signalbox node src/two-factor-off.js yourname
```

If you installed SignalBox with the Proxmox script, run it from the Proxmox host, with your container's number:

```sh
pct exec 110 -- docker exec signalbox node src/two-factor-off.js yourname
```

Then sign in with your password within the hour. You still need the password, and nothing changes for anyone else.

## The code doesn't work

- Codes go by the time. If the clock on your server is more than half a minute off, none of them will work. In a Proxmox container, the time comes from the Proxmox host.
- Each code works once. If you just used it somewhere else, wait for the next one.
- Five wrong tries lock you out from that address for 15 minutes, the same as wrong passwords.
