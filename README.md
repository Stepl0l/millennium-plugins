# Millennium plugins for Steam

Nine plugins for [Millennium](https://steambrew.app), the Steam client mod framework. Windows only, built for Millennium 3.10.0.

| Plugin | What it does |
| --- | --- |
| Game Toolkit | Folder shortcuts, disk space, save backups, launch option checkboxes and profiles, a starting volume that remembers your changes, and screenshot copies on each game's page |
| Plugins Tab | Adds a Plugins tab at the top of Steam that opens every plugin's page at full width |
| Leftover Cleaner | Finds folders left by uninstalled games, and shader caches, and moves them to the Recycle Bin |
| What Changed | Lists a game's updates since you last played it |
| Playtime History | Charts your play time by day, week or month, from the day you turn it on |
| Surplus Finder | Marks spare cards, backgrounds and emoticons in your Steam inventory, and can show only those. It cannot sell or trade |
| Delisted Shelf | Collects your games that are no longer sold on Steam, with a switch to include family shared games |
| Achievement Alert | Tells you when a game you finished gets new achievements |
| Moonlight Launcher | Streams a game from another PC with Moonlight. See [its setup guide](plugins/moonlight-launcher/SETUP.md) |

Also here:

- **Recent Chats, faster copy:** a changed version of [Recent Chats](https://github.com/Alex979/Steam-Recent-Chats-plugin) by Alex979 (MIT License). It no longer slows Steam down on accounts with thousands of chats, lets you choose how many chats to load, and lists unread chats first. See [what was changed](install/recent-chats/CHANGES.md).
- **Red name:** a small style that always shows your own name in red. See [Red name](#red-name).

## Install

These steps also work after reinstalling Windows.

1. Install Steam and sign in.
2. Install [Millennium](https://steambrew.app), then open Steam once so it can set itself up.
3. On this page, choose **Code > Download ZIP**.
4. Right-click the ZIP, choose **Extract All**, then open the `install` folder inside.
5. Copy the `.star` files you want into `C:\Program Files (x86)\Steam\millennium\plugins`. If Windows asks for permission, choose **Continue**.
   For Recent Chats, copy the whole `recent-chats` folder instead, and replace the old one if you have it.
6. Choose **Steam > Exit**, then open Steam again.
7. Turn the plugins on in Millennium's plugin list.

For just one plugin, open the [`install`](install) folder here, click its `.star` file and press the download button. Then carry on from step 5.

Moonlight Launcher goes on the PC you play on, not the one that runs the game.

### Red name

Your own name turns red in the Friends window, in chats and on the account button, with any theme. Only you see it.

1. Open [`quick-css/red-name.css`](quick-css/red-name.css) and copy everything in it.
2. Paste it at the end of `C:\Program Files (x86)\Steam\millennium\config\quick.css`, or into Quick CSS in Millennium's settings.
3. Restart Steam if the colour does not change.

For another colour, change `#ff3b3b`.

### Before you wipe a PC

Your own data is not part of this download. Copy these folders to another drive or the cloud:

- `Documents\Game Toolkit Backups`: save backups and launch profiles. If you chose another backup folder, copy that too.
- `Documents\Steam Playtime History`: your recorded play time.

After reinstalling, put them back in Documents before you turn the plugins on. If you used another backup folder, put it back in the same place and choose it again in Game Toolkit. Other plugin settings may return to their defaults.

## When Steam updates

Most Steam updates should not affect these plugins, but one that changes a part of Steam a plugin relies on can break it until it is fixed.

| Risk | Plugins | Why |
| --- | --- | --- |
| Most likely to break | Plugins Tab, Surplus Finder, Game Toolkit's button and size display, What Changed's item on game pages, Recent Chats, the red name on the account button | They add things to Steam's own pages |
| Could break | Delisted Shelf, Achievement Alert, Playtime History, Moonlight Launcher | They rely on information or features inside Steam, which change less often |
| Least likely | Leftover Cleaner, Game Toolkit's save backups | They mostly work with files on your PC |

Steam's inventory is a web page, so it can change at any time, even without a Steam update.

A large Steam update can also break Millennium itself. Plugins and themes then stop working until Millennium is updated.

A broken plugin usually shows up as a missing button, an empty list or an error message. Save backups and recorded play time are ordinary files in Documents, so they stay there, but play time may not be recorded while Playtime History is broken.

These plugins do not update themselves. If one stops working:

1. Check for a Millennium update first, especially if every plugin stopped at once.
2. Look here for a newer version of the plugin. Copy its `.star` file over the old one, as in [Install](#install), then choose **Steam > Exit** and open Steam again.

## Status

These are early versions. They pass their own tests, but most have had little or no use in a real Steam client yet. Surplus Finder's inventory view, Plugins Tab and Game Toolkit's starting volume are the newest and least proven.

## Build

In a plugin's folder, with [Bun](https://bun.sh):

```
bun install
bun node_modules/@steambrew/starlight/bin/starlight.js pack --release
```

This writes a file called `dist`. Rename it to `local.<plugin>.star`. Use `--release`: other builds can include the path of your own folder.
