# Millennium plugins for Steam

Nine plugins for [Millennium](https://steambrew.app), the Steam client mod framework. Windows only, built for Millennium 3.10.0.

| Plugin | What it does |
| --- | --- |
| Game Toolkit | Folder shortcuts, save backups, launch option profiles and screenshot copies on each game's page |
| Leftover Cleaner | Finds folders left by uninstalled games, and shader caches, and moves them to the Recycle Bin |
| Bookshelf | Shows your games as boxes on a shelf |
| What Changed | Lists a game's updates since you last played it |
| Playtime History | Charts your play time by day, week or month, from the day you turn it on |
| Surplus Finder | Lists duplicate cards, backgrounds and emoticons. It cannot sell or trade |
| Delisted Shelf | Collects your games that are no longer sold on Steam, with a switch to include family shared games |
| Achievement Alert | Tells you when a game you finished gets new achievements |
| Moonlight Launcher | Streams a game from another PC with Moonlight. See [its setup guide](plugins/moonlight-launcher/SETUP.md) |

## Install

1. Install [Millennium](https://steambrew.app).
2. Copy the `.star` files you want from [`install`](install) to `C:\Program Files (x86)\Steam\millennium\plugins`.
3. Choose **Steam > Exit**, then open Steam again.
4. Turn the plugins on in Millennium's plugin list.

Moonlight Launcher goes on the PC you play on, not the one that runs the game.

## Status

These are early versions. They pass their own tests, but most have had little or no use in a real Steam client yet. Surplus Finder is the least proven.

## Build

In a plugin's folder, with [Bun](https://bun.sh):

```
bun install
bun node_modules/@steambrew/starlight/bin/starlight.js pack --release
```

This writes a file called `dist`. Rename it to `local.<plugin>.star`. Use `--release`: other builds can include the path of your own folder.
