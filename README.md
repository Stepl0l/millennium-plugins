# Millennium plugins for Steam

Nine plugins for [Millennium](https://steambrew.app), the Steam client mod framework. Windows only, built for Millennium 3.10.0.

| Plugin | What it does |
| --- | --- |
| Game Toolkit | Folder shortcuts, disk space, save backups, launch option profiles and screenshot copies on each game's page |
| Plugins Tab | Adds a Plugins tab at the top of Steam that opens every plugin's page at full width |
| Leftover Cleaner | Finds folders left by uninstalled games, and shader caches, and moves them to the Recycle Bin |
| What Changed | Lists a game's updates since you last played it |
| Playtime History | Charts your play time by day, week or month, from the day you turn it on |
| Surplus Finder | Marks spare cards, backgrounds and emoticons in your Steam inventory, and can show only those. It cannot sell or trade |
| Delisted Shelf | Collects your games that are no longer sold on Steam, with a switch to include family shared games |
| Achievement Alert | Tells you when a game you finished gets new achievements |
| Moonlight Launcher | Streams a game from another PC with Moonlight. See [its setup guide](plugins/moonlight-launcher/SETUP.md) |

## Install

These steps also work after reinstalling Windows.

1. Install Steam and sign in.
2. Install [Millennium](https://steambrew.app), then open Steam once so it can set itself up.
3. On this page, choose **Code > Download ZIP**.
4. Right-click the ZIP, choose **Extract All**, then open the `install` folder inside.
5. Copy the `.star` files you want into `C:\Program Files (x86)\Steam\millennium\plugins`. If Windows asks for permission, choose **Continue**.
6. Choose **Steam > Exit**, then open Steam again.
7. Turn the plugins on in Millennium's plugin list.

For just one plugin, open the [`install`](install) folder here, click its `.star` file and press the download button. Then carry on from step 5.

Moonlight Launcher goes on the PC you play on, not the one that runs the game.

### Before you wipe a PC

Your own data is not part of this download. Copy these folders to another drive or the cloud:

- `Documents\Game Toolkit Backups`: save backups and launch profiles. If you chose another backup folder, copy that too.
- `Documents\Steam Playtime History`: your recorded play time.

After reinstalling, put them back in Documents before you turn the plugins on. If you used another backup folder, put it back in the same place and choose it again in Game Toolkit. Other plugin settings may return to their defaults.

## Status

These are early versions. They pass their own tests, but most have had little or no use in a real Steam client yet. Surplus Finder's inventory view and Plugins Tab are the newest and least proven.

## Build

In a plugin's folder, with [Bun](https://bun.sh):

```
bun install
bun node_modules/@steambrew/starlight/bin/starlight.js pack --release
```

This writes a file called `dist`. Rename it to `local.<plugin>.star`. Use `--release`: other builds can include the path of your own folder.
