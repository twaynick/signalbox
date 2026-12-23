# Releasing SignalBox

Pushing a version tag (like `v0.3.0`) makes GitHub:
1. run the tests
2. check that the tag matches `version` in `package.json`
3. build the image for both normal PCs/servers (amd64) and ARM (Raspberry Pi, Apple Silicon)
4. publish it as `ghcr.io/<you>/signalbox` with the tags `0.3.0`, `0.3` and `latest`

The workflow is `.github/workflows/release.yml`. The image starts out **private**.

## Every release

1. **Bump the version** in `package.json` (for example `0.4.0` → `0.4.1`), and the same numbers in `roku/manifest` (major/minor/build_version) and at the top of `README.md` (`npm test` fails if it's behind). Add a section to `CHANGELOG.md`.
2. **Commit and push** to `main` with GitHub Desktop as usual.
3. **Tag it.**
   - In GitHub Desktop: open the History tab, right-click your latest commit, choose **Create Tag…**, type `v0.3.1` (with the **v**), then press **Push origin**. GitHub Desktop pushes the tag along with it.
   - Or on GitHub.com: **Releases → Draft a new release → Choose a tag**, type `v0.3.1`, choose **Create new tag on publish**, target `main`, paste the changelog section, then **Publish release**.
4. **Watch it build:** go to the repo's **Actions** tab, then **Release image**. It takes about 5–10 minutes (the ARM build is the slow part). A red ❌ on the "tag must match" step means `package.json` and the tag disagree. Fix `package.json`, delete the tag, and tag again.
5. **Check the package:** your GitHub profile → **Packages** → `signalbox`. You should see `0.3.1` and `latest`.

### Tag rules
- Always `v` + three numbers: `v0.3.1`, `v1.0.0`. Tags like `v0.3` or `0.3.1` don't trigger the build.
- Never reuse or move a tag. If a release is wrong, ship the next number.
- To delete a bad tag: GitHub.com → **Tags** → the tag → **Delete**. Then delete it in GitHub Desktop too, or it gets pushed again.

## If the image step fails

- **"authentication required - incorrect username or password" or "429 Too Many Requests"** while pulling an image: that's Docker Hub's pull limit, not a password. The workflow already avoids Docker Hub by pulling from `mirror.gcr.io`. If you add a new image (another `FROM`, a new action), take it from `mirror.gcr.io/…` or `ghcr.io/…` too, not plain Docker Hub names.
- To try again without a new tag: **Actions → Release image → Run workflow** (or **Re-run failed jobs** on the failed run).

## After a release

- **The image:** `ghcr.io/twaynick/signalbox:latest` (plus `:0.4.0` and `:0.4`). The package is public, so servers pull it without signing in. Update with `docker compose pull && docker compose up -d`, or `signalbox-update` in an LXC made by the Proxmox script.
- **The Roku app:** the release on GitHub has `signalbox-roku-vX.Y.Z.zip` attached. Sideload it, or sign it on a TV and upload the `.pkg` to the Roku developer dashboard (see [roku/README.md](roku/README.md)). Remember to bump `roku/manifest` along with `package.json`, because the release check compares both with the tag.

## Making the image public (once)

The first time a release builds, open your profile → **Packages** → `signalbox` → **Package settings** → **Change visibility** → **Public**. Every later release stays public.
