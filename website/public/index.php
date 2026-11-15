<?php
// endtime-instruments.org/cmd: the product page and the list of releases from
// GitHub (lib/releases.php). Copy follows docs/15-positioning.md; the feature
// grid comes from _lib/features.json, which the release skill keeps current.

declare(strict_types=1);
require __DIR__ . '/_lib/releases.php';
require __DIR__ . '/_lib/layout.php';
require __DIR__ . '/_lib/plugins.php';

/** The feature grid: [{title, text, badge?}]. */
function features(): array
{
    return json_decode((string) file_get_contents(__DIR__ . '/_lib/features.json'), true, 8, JSON_THROW_ON_ERROR)['features'];
}

/** The core's window types (_data/windows-builtin.json, from the app by scripts/plugins-catalog.mjs): [{id, title, description?, icon}]. */
function core_windows(): array
{
    return json_decode((string) @file_get_contents(__DIR__ . '/_data/windows-builtin.json'), true, 8)['windows'] ?? [];
}

/** A Phosphor glyph by name, inline (_data/phosphor.json, as the plugins page draws them). */
function window_glyph(?string $name): string
{
    $shapes = $name ? (plugin_phosphor()[$name] ?? null) : null;
    return $shapes ? '<svg class="glyph" viewBox="0 0 256 256" aria-hidden="true">' . $shapes . '</svg>' : '<span class="glyph"></span>';
}

$releases = releases();
$latest = null;
foreach ($releases as $r) {
    if (!$r['prerelease']) {
        $latest = $r;
        break;
    }
}

page_start('cmd', 'A software workbench for macOS. Terminals, coding agents, web and file browsers, an editor and windows Magic builds when you ask, side by side in one workspace per project, arranged however you work.', '');
?>
<h1>cmd</h1>
<p class="lede">A software workbench for macOS. Terminals, coding agents, web and file browsers, an editor and windows Magic builds when you ask, side by side in one workspace per project, arranged however you work.</p>
<p class="cta">
<?php if ($latest): ?>
  <a class="button" href="<?= h($latest['dmg'] ?? $latest['url']) ?>">Download <?= h($latest['tag']) ?></a>
<?php endif ?>
  <a class="button secondary" href="https://github.com/janoelze/cmd">View on GitHub</a>
</p>

<div class="hero-shots" aria-roledescription="slideshow">
  <img class="on" src="shots/grid-dark.png" width="1498" height="898" alt="The grid: usage and CI windows, four Claude Code sessions, a shader, the file browser and a shell">
  <img src="shots/lo/light-files.png" data-full="shots/light-files.png" width="1498" height="898" alt="A light theme: the file browser on the repo next to a CI window">
  <img src="shots/lo/canvas-shader.png" data-full="shots/canvas-shader.png" width="1498" height="898" alt="The canvas: a shader window and the file browser">
  <img src="shots/lo/strip-agents.png" data-full="shots/strip-agents.png" width="1498" height="898" alt="The strip: two Claude Code sessions side by side with a CI window">
  <img src="shots/lo/light-palette.png" data-full="shots/light-palette.png" width="1498" height="898" alt="The command palette over the canvas, in a light theme">
  <img src="shots/lo/json.png" data-full="shots/json.png" width="1498" height="898" alt="A JSON window on package.json next to the Navigator and a CI window">
  <img src="shots/lo/maps.png" data-full="shots/maps.png" width="1498" height="898" alt="The strip: Google Maps in a browser window between the Navigator and a CI window">
  <img src="shots/lo/site.png" data-full="shots/site.png" width="1498" height="898" alt="The strip: this website in a browser window between the Navigator, a usage window and a CI window">
  <img src="shots/lo/canvas-commands.png" data-full="shots/canvas-commands.png" width="1498" height="898" alt="The canvas: the file browser, a Hacker window, the Commands window and a Claude Code session, with the Navigator docked on the right">
  <img src="shots/lo/strip-hacker.png" data-full="shots/strip-hacker.png" width="1498" height="898" alt="The strip: a Claude Code session and a Hacker window between the file browser and the Navigator">
  <img src="shots/lo/top.png" data-full="shots/top.png" width="1498" height="898" alt="The strip: the Navigator, a usage window, top in a terminal and a CI window">
  <img src="shots/lo/stats.png" data-full="shots/stats.png" width="1498" height="898" alt="The strip: the Navigator over a Claude Code session, the Stats window and a CI window">
  <img src="shots/lo/jam.png" data-full="shots/jam.png" width="1498" height="898" alt="The grid: a Visualizer window on system audio next to a Jam window playing a Strudel pattern">
  <img src="shots/lo/painting.png" data-full="shots/painting.png" width="1498" height="898" alt="The strip: the Navigator over a Claude Code session, a still life in a browser window and the Actions window">
  <img src="shots/lo/light-hn.png" data-full="shots/light-hn.png" width="1498" height="898" alt="A light theme: Hacker News in a browser window between the Navigator and the Actions window">
  <img src="shots/lo/light-wikipedia.png" data-full="shots/light-wikipedia.png" width="1498" height="898" alt="A light theme: an agent reading Wikipedia in browser windows beside it, on Voyager 1 and cosmochemistry">
  <img src="shots/lo/light-now-playing.png" data-full="shots/light-now-playing.png" width="1498" height="898" alt="A light theme: the Navigator, the Now Playing window on a song and top in a terminal">
</div>
<script>
// Shuffle the hero screenshots, fade the gallery in from a blur once the first has loaded,
// then crossfade through them; reduced motion shows one at random. Without
// script the first one shows. All but that one start as small stand-ins
// (shots/lo/, from shots.mjs) and get their full image one at a time: the one
// showing and the next; the crossfade waits until the next has fully loaded.
(() => {
  const box = document.querySelector(".hero-shots");
  const shots = [...box.children];
  for (let i = shots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shots[i], shots[j]] = [shots[j], shots[i]];
  }
  for (const s of shots) { s.classList.remove("on"); box.append(s); }
  shots[0].classList.add("on");
  // The full image, decoded before it replaces the stand-in, so the swap is
  // instant. Resolves either way: on an error the stand-in stays.
  const loading = new Map();
  const full = (img) => {
    if (!loading.has(img)) {
      const src = img.dataset.full;
      const pre = src ? new Image() : img;
      if (src) pre.src = src;
      loading.set(img, pre.decode().then(() => {
        if (src) { img.src = src; delete img.dataset.full; return img.decode(); }
      }).catch(() => {}));
    }
    return loading.get(img);
  };
  // Hidden until the first screenshot (its stand-in) has loaded, then faded in
  // from a blur; the crossfade starts from there.
  const cycle = shots.length > 1 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let shown = false;
  const reveal = () => {
    if (shown) return;
    shown = true;
    box.classList.add("revealing");
    box.classList.remove("loading");
    setTimeout(() => box.classList.remove("revealing"), 1800); // after the 1.6 s transition
    full(shots[0]).then(() => { if (cycle) full(shots[1]); });
    if (!cycle) return;
    let i = 0;
    const next = async () => {
      const j = (i + 1) % shots.length;
      await full(shots[j]);
      if (!document.hidden) {
        shots[i].classList.remove("on");
        shots[j].classList.add("on");
        i = j;
        full(shots[(i + 1) % shots.length]);
      }
      setTimeout(next, 3500);
    };
    setTimeout(next, 3500);
  };
  box.classList.add("loading");
  shots[0].decode().then(reveal, reveal);
  setTimeout(reveal, 3000);
})();
</script>

<section class="why">
<h2>Why I'm building this</h2>
<div class="cols">
<p>For better or worse, I'm going to spend the rest of my working life in terminals. That's where most of my work happens, and it won't change anytime soon. What's increasingly silly is how ineffective my workflow around them has become.</p>
<p>I'm an engineer and designer with 15 years of experience, and yet I found myself shortcut-switching between tabs like a lunatic, trying to remember which session was doing what. Occasionally, I'd stumble across one that had been waiting for my feedback for 30 minutes. I'm objectively a power user, but I didn't feel like one anymore.</p>
<p>Looking at newer terminal emulators and agent tools didn't help much either. Agent orchestrators often impose their own workflows, with crazy levels of engineering and UI complexity.</p>
<p>I started building cmd, a software workbench that embraces very normal workflows (you know... where people do things) and brings my tools together in one place.</p>
<p>A workspace per project holds everything I'm working on: terminals, browsers, text editors, and more. There are a few view modes, but the Strip, inspired by <a href="https://www.youtube.com/watch?v=TOPfzaKGWK8">PaperWM</a>, is by far my favorite. Windows sit side by side in a row you scroll through, making it easy to keep multiple terminals, agents, and a browser in view.</p>
<p>Enable AI in the settings and cmd starts understanding what's happening across your workspaces. It recognizes terminals running agents, helps you keep track of what they're doing, surfaces sessions that need your attention, and suggests smart actions.</p>
<p>Most of what I open stays inside cmd, too. Open a file from your shell and it appears in the current workspace, whether it's a folder, text or code, Markdown, JSON, a PDF, an image, a SQLite database, a Strudel pattern, or a URL in the browser.</p>
<p>With Magic, you can ask for a new window on the spot: open merge requests, queue depth, recent CI runs, or whatever else you need. The built-in agent builds it on top of tools already on your machine, from <code>gh</code> and <code>kubectl</code> to your own scripts.</p>
<p>cmd deliberately stays unopinionated. It bets on terminals and the tools you already know, and on the idea that they'll still matter when the next model arrives.</p>
<p>I'm building cmd mostly for myself, in the open. But I'm hoping it fits your workflow, too.</p>
</div>
</section>

<hr>

<div class="features">
<?php foreach (features() as $f): ?>
  <div><h3><?= h($f['title']) ?><?php if (isset($f['badge'])): ?> <span class="pill"><?= h($f['badge']) ?></span><?php endif ?></h3><p><?= rich($f['text']) ?></p></div>
<?php endforeach ?>
</div>

<h2>Windows</h2>
<p class="muted"><?= rich('Anything on the board is a window, whoever made it. These come with cmd; plugins and Magic add more. ⌘N lists them all.') ?></p>
<ul class="windows">
<?php foreach (core_windows() as $w): ?>
  <li><?= window_glyph($w['icon'] ?? null) ?><span><b><?= h($w['title']) ?></b><?= h($w['description'] ?? '') ?></span></li>
<?php endforeach ?>
</ul>

<h2>Releases</h2>
<?php if (!$releases): ?>
<p class="muted">The release list is unavailable right now. See <a href="https://github.com/janoelze/cmd/releases">GitHub</a>.</p>
<?php else: ?>
<ol class="releases">
<?php foreach (array_slice($releases, 0, 6) as $r): ?>
  <li<?= $r === $latest ? ' class="latest"' : '' ?>>
    <a class="tag" href="<?= h($r['url']) ?>"><?= h($r['tag']) ?></a>
    <span class="badges"><?= $r === $latest ? '<span class="pill accent">Latest</span>' : '' ?><?= $r['prerelease'] ? '<span class="pill">Pre-release</span>' : '' ?></span>
    <time datetime="<?= h($r['published']) ?>"><?= h($r['date']) ?></time>
    <span class="size"><?= $r['size'] ? h(number_format($r['size'] / 1048576)) . ' MB' : '' ?></span>
    <?php if ($r['dmg']): ?><a class="button secondary small" href="<?= h($r['dmg']) ?>">Download</a><?php else: ?><span></span><?php endif ?>
  </li>
<?php endforeach ?>
</ol>
<p class="more"><a href="releases/">What's new in every release →</a></p>
<script>
// Release times in the reader's time zone ("Oct 4, 22:58").
for (const t of document.querySelectorAll(".releases time")) {
  const d = new Date(t.dateTime);
  if (!isNaN(d)) t.textContent = d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
</script>
<?php endif ?>
<h2>System requirements</h2>
<dl class="reqs">
  <div><dt>Mac</dt><dd>Apple silicon</dd></div>
  <div><dt>macOS</dt><dd>13 or later</dd></div>
  <div><dt>Disk</dt><dd>350 MB</dd></div>
  <div><dt>Optional</dt><dd>Anthropic or OpenAI API key</dd></div>
</dl>
<?php
page_end();
