# Basted Pocket for Android

Share a link to Basted Pocket, pick its tags, and the app commits the link to `links.md` together with what the page holds.

## What it saves

The app opens the page in the phone's own browser engine (WebView) and saves, in one commit:

- the link and its tags, in `links.md`
- `archive/<id>/data.json`: all of the page's JSON-LD, its title, author, dates and text, in the form `scripts/scrapeContent.ts` writes, so the site build does not fetch the page again
- `archive/<id>/image.jpg`: its photo
- `archive/<id>/snapshot.mht`: a full copy with styles and photos, which opens in Chrome

When a site wants you to sign in, or to prove you are human, tap "Open page" and do it there. The app keeps its own cookies, so once per site is normally enough. "Sign in with Google" does not work inside apps; use an email address and password.

This repository is public. So once you have opened a site's page in the app, full copies are switched off for that site, because you may be signed in. You can switch one on; it is still left out if it holds one of the site's cookies. Menus, headers and forms are never part of the saved text.

A page that was saved before is not replaced, because recipe files cite its paragraphs by number. It only gains a full copy if it had none.

The app can be on several phones. Every save starts from the newest commit on GitHub and applies only what you changed on that phone, so links, tags and pages saved elsewhere in the meantime are kept.

If the page cannot be read, the link is saved alone, and the site build tries to fetch it.

## Suggested tags

The site build learns from the tags in `links.md` and publishes `new/tag-model.json`. When the app has read a recipe, it offers the likely tags and ticks those that would be right about nine times in ten. It does not tick any for a link that already has tags. `scripts/shared/suggest.js` does the guessing, in the build and in the app.

## Set up

The app needs a GitHub key: a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for this repository only, with "Contents" set to read and write. It gets one in one of three ways:

- From version 1 of the app, which had the key built in, while that is still installed. This happens by itself.
- From another phone: open Basted Pocket there, tap "Send the app", then "Show the setup code", and scan the code from the new phone.
- By pasting one.

The key stays on the phone: it is not in the app file, the log or a backup.

## Build

Needs Java 17 and the Android SDK.

```bash
cp local.properties.sample local.properties   # set sdk.dir
./gradlew testDebugUnitTest installDebug
```

`ghOwner`, `ghRepo` and `ghPath` in `local.properties` point the app at another repository.

## Where things are

- `app/src/main/assets/capture.js` reads the page
- `ui/PageReader.kt` holds the WebView, the logins and the full copy
- `data/SavedPage.kt` lays out the files for `archive/`
- `data/GitHubClient.kt` makes the commit, and starts again from the newest `links.md` when someone else pushed first
- `data/TagParser.kt` reads and writes the lines of `links.md`
