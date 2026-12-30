# Changes in this copy

This is [Recent Chats](https://github.com/Alex979/Steam-Recent-Chats-plugin) 0.4.1 by Alex979, under the MIT License in `LICENSE`. It is not the official version.

Two things are different, both in `.millennium/Dist/index.js`:

- **Only the 200 newest chats are read, plus any unread ones.** The original reads every chat you ever had. On an account with about 6,000 chats, that sent about 6,000 history requests at once and slowed Steam down when Friends opened. Search only finds the chats that were read.
- **Unread chats are listed first.**

`README.md` is the original and describes the original version. Updating the plugin through Millennium replaces these changes.
