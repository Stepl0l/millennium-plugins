# Playing your gaming PC's games on the TV PC

## Try this first: Steam Remote Play

It is built into Steam, needs nothing extra, and may be all you need.

1. On both PCs, sign in to Steam with the same account and connect to the same network.
2. On both, open Steam > Settings > Remote Play and turn it on.
3. On the TV PC, open a game installed on the gaming PC. Use the arrow beside Install or Play to pick the gaming PC, then choose Stream.

If that looks and feels good, stop here. Moonlight is worth the extra setup if the picture stutters or you want more control over quality.

## Moonlight and Sunshine

The gaming PC runs **Sunshine**, which sends the picture. The TV PC runs **Moonlight**, which shows it. Use a network cable on both PCs if you can, or at least on the gaming PC.

### 1. On the gaming PC

1. Install Sunshine from its official page: https://github.com/LizardByte/Sunshine/releases
2. Open https://localhost:47990 in a browser. The browser warns about the certificate; that is expected, because Sunshine makes its own.
3. Create a username and password when asked, and keep them safe. Anyone with them can control this PC.
4. Note the PC's name: Windows Settings > System > About, at the top.

Keep Sunshine to your home network. Don't open its ports on your router.

### 2. On the TV PC

1. Install Moonlight from https://moonlight-stream.org
2. Install the Moonlight Launcher plugin in Steam. It is only needed on this PC.
3. Open the plugin's settings, type the gaming PC's name and choose **Save and test connection**. If the name doesn't work, use the address instead, such as 192.168.1.20.
4. If it says the PCs aren't paired, choose **Pair**. Moonlight shows a four-digit PIN.
5. On the gaming PC, open **PIN** in Sunshine's page and type it in. Then test the connection again.

### 3. Add your games to Sunshine

Moonlight can only start what Sunshine lists. New installs already list Desktop and Steam Big Picture, so you can start with those and pick a game by hand.

To start a game directly, do this once per game on the gaming PC, where the game is installed:

1. In the TV PC's Steam, open the game's page, select the moon button and choose **How to add this game**. It has copy buttons for the two texts below.
2. In Sunshine's page, go to **Applications** and choose **Add New**.
3. Application Name: the game's name.
4. Leave Command empty. Under **Detached Commands**, choose **Add Detached Command** and enter `steam://rungameid/` followed by the game's Steam number, for example `steam://rungameid/1145350`.
5. Save. On the TV PC, choose **Refresh the list** in the moon menu.

Leave quote marks (") out of the name; the plugin won't start names that contain them.

### 4. Play

Open the game's page on the TV PC, select the moon button and choose **Stream**. If the plugin picked the wrong entry, or none, use **Choose what starts for this game**.

To leave: press Ctrl+Alt+Shift+Q, or Start + Select + both shoulder buttons on a controller. The game keeps running on the gaming PC until you close it there.

## If something goes wrong

- **Couldn't reach the gaming PC:** check that it is on, awake and running Sunshine. Allow Sunshine through its firewall for private networks. Try the address instead of the name.
- **Not paired:** choose Pair in the plugin's settings and follow the steps above.
- **Not in the list:** add the game to Sunshine, then refresh the list.
- **Stutter:** use a network cable, or choose a lower bitrate or resolution in the plugin's settings.
- **A black screen or a password box:** unlock the gaming PC first.
