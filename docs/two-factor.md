# Two-factor sign-in

When this is on, SignalBox asks for a 6-digit code from an app on your phone after you type your password. Someone who gets hold of your password can't sign in without the code. If you can open SignalBox from outside your home, I'd turn it on, at least for the admins.

It's off by default, and everyone decides for their own account.

## Turn it on

You need an authenticator app on your phone. Google Authenticator, Microsoft Authenticator, 1Password and Bitwarden all work, and so does the Passwords app that comes with an iPhone.

1. Go to **Account → Two-factor sign-in**, press **Turn on** and type your password.
2. Scan the QR code with the app. If you're doing this on the phone that has the app, press **Open in my app**, or copy the key and add it by hand.
3. Type the code the app shows.
4. Save the 10 recovery codes somewhere. SignalBox only shows them this once.

You stay signed in on the browsers and TVs you already use. SignalBox asks for a code when you sign in on a new one, and doesn't ask there again as long as you keep using it.

## Recovery codes

Recovery codes are for when you don't have your phone. When SignalBox asks for the 6-digit code, press **Use a recovery code** and type one. Each code only works once.

Don't keep them only on your phone. Paper is fine, or a password manager you can also open on your computer. If you're running out, go to **Account → Two-factor sign-in → New recovery codes** for 10 more. The old ones stop working.

## Getting a new phone

Some authenticator apps move your codes to the new phone, and then you don't have to do anything. If yours doesn't, turn two-factor sign-in off and on again while you still have the old phone, and scan the new QR code with the new one.

## On a TV

If you link a TV with its QR code, or by typing its code into SignalBox, nothing changes, because you've already signed in on your phone.

Signing in on the TV with your username and password asks for the 6-digit code after your password. On a Roku, you need version 0.88 of the app or newer for that. Older versions tell you to update, or to link with the code.

## Lost your phone and your recovery codes?

Ask an admin to go to **Settings → People → Turn off two-factor**. You can then sign in with just your password and turn it on again with your new phone.

If you're the only admin, run this on the server with your username:

```sh
docker exec signalbox node src/two-factor-off.js yourname
```

If you used the Proxmox script, run it on the Proxmox host, with your container's number in place of 110:

```sh
pct exec 110 -- docker exec signalbox node src/two-factor-off.js yourname
```

Then sign in with your password within the hour. This only affects your account, and you still need the password.

## The code doesn't work

The codes depend on the time, so none of them work if your server's clock is off by more than half a minute. A Proxmox container gets its time from the Proxmox host.

You also can't use the same code twice. If you just used it somewhere else, wait for the next one.

After five wrong tries, you're locked out from that address for 15 minutes, the same as with wrong passwords.
