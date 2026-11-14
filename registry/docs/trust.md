# The trust model

What installing a plugin or a theme means for your Mac, in plain words. Back to the [README](../README.md#trust).

**Plugins run with cmd's full access to your Mac.** A plugin's code runs inside cmd, like an extension in VS Code or a plugin in Obsidian: it can do anything cmd can, which is anything you can. There is no sandbox, and `permissions` are a promise the author makes, shown to you before you install, not a lock.

What keeps that safe enough:

- **You choose.** cmd installs a plugin only when you ask, and asks you to confirm first, with what it says it does.
- **Review.** Every plugin and every update enters this index by a pull request a maintainer reviews against the [checklist](review.md#review-checklist).
- **Pinned releases.** The index pins each release by its sha256, so what you install is exactly what was reviewed; a changed file doesn't install.
- **No scripts.** cmd never runs install scripts and never installs dependencies: a plugin arrives built.
- **Off switches.** Turn any plugin off in the Library. Settings → Plugins → Load plugins off (or `CMD_NO_PLUGINS=1`) starts cmd without any, except the ones that ship with it.
- **Isolation.** A plugin that throws is turned off and the reason shown; cmd keeps running.
- **[Blocking](review.md#blocking).** A maintainer can block a harmful or broken plugin, and cmd turns it off.

Install only plugins you trust, as you would any app.

**Themes** are data: one `.json` file of colours. Nothing in it runs, so cmd installs one without asking you to trust it (it still checks it).
