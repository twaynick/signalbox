# GitHub

Connect GitHub and your dashboard gets a card with your repos: when each one was last pushed, whether its latest build passed, and a way to start a failed build again. SignalBox can also keep copies of your repos on your server. Then you can do what you'd do in GitHub Desktop from any browser, even when your computer is off: fetch, pull, commit, push, make branches and tags, merge, and look through the history.

## Connect it

1. In SignalBox, open **Settings → Services → Code → GitHub** and press **Sign in with GitHub**. You get a short code.
2. Tap the code to copy it, press **Open GitHub** and paste it there.
3. GitHub shows what SignalBox asks for. Press **Authorize**. SignalBox notices by itself and says it's connected.

That's all. The GitHub card on your dashboard now has a **Copy to server** button next to each repo.

GitHub can't limit this kind of sign-in to a few repos, so SignalBox can reach every repo that you can. The sign-in goes straight from GitHub to your server. If a repo belongs to an organization, an owner there may have to approve SignalBox first. To end the sign-in, press **Disconnect** in SignalBox, then remove SignalBox from [your authorized apps](https://github.com/settings/applications) on GitHub.

### Or use a token

With a token, you choose which repos SignalBox may use and what it may do there.

1. Under **Use a token instead**, press **Make a token on GitHub**. The page that opens has the name, the expiry date and the permissions filled in: **Contents**, **Actions** and **Workflows** with read and write access, and **Pull requests** with read access.
2. Under **Repository access**, choose the repos, then press **Generate token**.
3. Copy the token, paste it into SignalBox and press **Test and save**.

When the token runs out, make a new one and paste it in the same place. You can leave out what you don't need. Without write access to Contents you can still pull, but not push. Workflows only matters if you push changes to files in `.github/workflows`. To make new repos from SignalBox, the token needs **All repositories** and **Administration** with read and write access too. An older classic token works as well, with the `repo` and `workflow` scopes.

## Where the copies go

SignalBox keeps them in its own data folder, under `repos`, so there's nothing to set up. It won't copy a repo that doesn't fit on the disk, and it always leaves 2 GB free. To delete a copy, click the repo, open the **GitHub** tab and press **Remove from server**. SignalBox first tells you if there's anything in it that isn't on GitHub.

If you want to open the files with other programs on your server, or keep them on another disk, give SignalBox a folder of your own instead. Make one on the machine that runs Docker (if you used the Proxmox script, that's SignalBox's own container, and its **Console** gets you there):

```sh
mkdir -p /opt/repos
chown -R 10001:10001 /opt/repos
```

`10001` is the user SignalBox runs as. It has to own the folder to be able to write in it. Then add this line to SignalBox's `docker-compose.yml`, under `volumes:`, next to the one that's there. The Proxmox script keeps that file in `/opt/signalbox`.

```yaml
      - /opt/repos:/repos
```

Run `docker compose up -d` in the folder with that file. From then on SignalBox only looks in that folder, so copy your repos to the server again if you already had some. Push your changes before you do that.

You can also put repos there yourself. SignalBox finds the ones directly in the folder and one folder deeper. If yours use a `git@github.com` address, that's fine, it goes over https instead of using an SSH key. Repos you copied in need the same owner, so run the `chown` line again afterwards. If Git then complains about "dubious ownership" when you use it as root, run `git config --global --add safe.directory '*'` once.

## Using it

**Fetch** asks GitHub what's new without touching your files. SignalBox also does that by itself, about every 15 minutes while someone has the dashboard open. **Pull** brings the new commits in, and **Push** sends yours to GitHub after you confirm it.

**New repo** makes one on GitHub, and puts a copy on your server. **Copy another repo** takes the address of any repo you can read on GitHub, including public ones that belong to somebody else.

Click a repo's name for everything else. It's split into five tabs.

### Changes

This lists the files that changed on the server. Click one to see what's different. Tick the files you want, write what you changed and press **Commit**. To commit only part of a file, open it and tap the lines you want to leave out. Files that often hold passwords, like `.env`, start out unticked, and **Ignore this file** adds a new one to `.gitignore`. The commit has the name from the repo's own Git settings, or your GitHub name and GitHub's private email address if there isn't one.

**Put aside** takes the ticked changes out of the way, like a stash, and **Bring back** returns them. **Discard** goes back to the last commit. Discarded changes are put aside too, so you can still get them back until you delete them there.

Until you push a commit, you can undo it or change it. **Undo last commit** gives you the files and the message back. **Change last commit** adds the ticked files to it, or only changes its message.

### History

Pick a branch and click a commit to see its files and what changed in them. From there you can tag it, start a branch at it, copy it to another branch (a cherry-pick) or revert it, which makes a new commit that takes its changes out again. **Look at this version** shows the files as they were back then. Commits you haven't pushed can also be moved up and down, joined into one, or undone back to the one you pick.

### Branches

You can make, switch, rename, merge, rebase and delete branches here. If you have changed files when you switch, they come along, unless you choose to leave them behind. Then they're put aside. **Merge** can put everything into one commit if you like that better (a squash). When a branch is on GitHub, **Open a pull request** takes you to GitHub's page for it.

### Tags

**New tag** names the newest commit, and **Tag** in the history names an older one. A tag is pushed to GitHub right away unless you turn that off. If the repo builds a release for each tag, that starts the build. **Delete** removes a tag, and if it's on GitHub, it's deleted there too after you confirm it. The commit it was on stays, and so do images and packages that were built from it. If the tag has a release on GitHub, GitHub turns that release into a draft.

### GitHub

Here are the latest builds and the open pull requests. The list keeps itself up to date while you look at it.

Press a build to see its jobs, how long each one took and which step it's on. You can also get there from the build status on the dashboard card. If a job failed, it's already open and shows what the step that failed wrote, with a **Copy** button. For the other jobs there's **Show the log**. **Cancel build** stops one that's still going, **Run failed jobs again** only does the part that went wrong, and **Run again** does all of it. GitHub gives out a job's log once that job is done, and for as long as it keeps logs, which is 90 days unless you changed that.

**Try it** switches your copy to a pull request, so you can look at its files on the server before you merge it on GitHub.

## Import a zip

If you have the new version of a project as a zip, you don't need a computer to get it into the repo. Press **Import zip** on the GitHub card, or in a repo's **Changes** tab, and pick the file. **Goes in** says which repo it's for. From the **Changes** tab that's the repo you're in. From the card, SignalBox looks for the repo that has the same files, or you can choose one yourself, before or after you pick the zip. If the repo isn't on your server yet, it's copied there first.

You then see which files are new, which ones change and which ones aren't in the zip. Nothing has happened to the repo at that point. Files that aren't in the zip stay in the repo, unless you tick the box to delete them. New files that often hold passwords, like `.env`, are left out unless you tick those. Links in a zip are left out as well.

If the repo already has everything in the zip, it says so. **Throw the zip away** gets rid of the zip and leaves the repo alone. If you press **Done** instead, the zip waits on the GitHub card for a day.

When it looks right, write a message and press the button. It can commit, push and make a tag in one go. If the zip has a `package.json` with a new version, the message is filled in, and so is the tag if your other tags look like `v1.2.3`. Clear the tag if you don't want one.

A zip can be up to 500 MB, and up to 1 GB unpacked. SignalBox keeps it for a day, or until you've used it or thrown it away. It's also gone after a restart.

### From the iPhone's Share button

Apple doesn't let web apps show up in the Share menu, but you can make a Shortcut that's in there. You only do this once.

1. Press **Import zip**, open **Send zips from the iPhone's Share button** and press **Make a key**. Keep that page open, because the key only shows once.
2. In the Shortcuts app, make a new shortcut called **Send to SignalBox**. In its details, turn on **Show in Share Sheet**, and let it receive only **Files**.
3. Add the action **Get Contents of URL**. Copy the address from SignalBox into it. The Shortcuts app may have put **Shortcut Input** in the address by itself. Take that out, because the address has to end with `/api/import`.
4. In the action's options, set **Method** to **POST**. Add a header called `Authorization`, and copy the text that starts with `Bearer` from SignalBox.
5. Set **Request Body** to **File** and pick **Shortcut Input**. This is the only place it goes.
6. Add **Show Notification** with **Contents of URL**, so you see whether it worked.

Apple changes the wording now and then, so the names may be a little different on your iPhone. The first time, iOS asks if the shortcut may connect to your server.

Now you can share a zip from the Files app to **Send to SignalBox**. It then waits on the GitHub card. A Shortcut doesn't send the file's name, so SignalBox names the zip after the project and version in it. If you've turned on [notifications](/docs/notifications/) on that phone, you also get one that opens it. The address has to be one your phone can reach, so if you want this to work away from home, open SignalBox at its outside address when you copy it.

The key can only drop off a zip. Somebody who finds it can't see your repos, commit or push, and you still look at every zip before it goes anywhere. **Turn it off** stops it from working.

## When both sides changed

If there are new commits on GitHub and on your server, **Pull** puts the ones from your server on top. If the same lines changed in both places, it leaves everything as it was and tells you. Open the repo and press **Merge** next to **To pull**. SignalBox then lists the files that need a decision. For each one, keep yours, keep theirs or edit the text yourself, then press **Finish**. **Cancel it** puts everything back.

SignalBox is careful with your work. It never forces a push, it doesn't change commits that are already on GitHub, and a pull stops if it would overwrite a file you changed.

A few things still need a terminal or GitHub Desktop: Git LFS files, submodules, and repos that depend on Git hooks. SignalBox doesn't run or download those.

If you use GitHub Desktop on your computer, keep using it. That's a separate copy, and the two meet on GitHub, so changes on your computer show up here once you push them.

Only admins see the card. The sign-in or token stays on your server and isn't written into the repos. Anyone who can change files in the repos folder on the server can change how Git behaves there, so only share that folder with people you trust. The copies aren't part of a SignalBox backup, but whatever you've pushed is safe on GitHub.

## Docker Compose

You only need this if you want a folder of your own for the copies. It's SignalBox's own compose file with that folder added. If SignalBox is already running, you only need the `/opt/repos` line. For the rest, see [what to change first](/docs/docker-compose/).

```yaml
services:
  signalbox:
    image: ghcr.io/twaynick/signalbox:latest
    container_name: signalbox
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    ports:
      - 1111:1111
    environment:
      - TZ=Etc/UTC
    volumes:
      - signalbox-config:/config
      - /opt/repos:/repos

volumes:
  signalbox-config:
```
