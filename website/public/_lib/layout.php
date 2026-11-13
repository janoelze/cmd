<?php
// Page chrome shared by the product, plugins, releases and usage pages: head, nav
// and the stylesheet (dark only, see :root).

declare(strict_types=1);

/** Where the site is served; social previews need absolute URLs. */
const SITE_URL = 'https://endtime-instruments.org/cmd/';

function h(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES);
}

/** Escapes $s and renders its `code` spans as <code> and shortcuts (⇧⌘F, ⌘-click) as <kbd>. */
function rich(string $s): string
{
    $s = preg_replace('/`([^`]+)`/', '<code>$1</code>', h($s));
    $s = preg_replace('/[⌃⌥⇧⌘]+(?:[A-Z0-9,↩↑↓←→]|(?=-))/u', '<kbd>$0</kbd>', $s);
    return preg_replace('/\(<kbd>[^<]*<\/kbd>\)/u', '<span class="nowrap">$0</span>', $s); // "(⇧⌘N)" never breaks after "("
}

function page_start(string $title, string $description, string $current): void
{
    $nav = ['' => 'cmd', 'plugins/' => 'Plugins', 'releases/' => 'Releases', 'usage/' => 'Usage'];
    $GLOBALS['site_root'] = str_repeat('../', substr_count($current, '/')); // relative, so it works under /cmd/ and locally
    $url = SITE_URL . $current;
    ?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= h($title) ?></title>
<meta name="description" content="<?= h($description) ?>">
<link rel="canonical" href="<?= h($url) ?>">
<meta name="theme-color" content="#050506">
<link rel="icon" type="image/png" sizes="64x64" href="<?= h($GLOBALS['site_root']) ?>assets/icon-64.png">
<link rel="apple-touch-icon" href="<?= h($GLOBALS['site_root']) ?>assets/icon-180.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="cmd">
<meta property="og:title" content="<?= h($title) ?>">
<meta property="og:description" content="<?= h($description) ?>">
<meta property="og:url" content="<?= h($url) ?>">
<meta property="og:image" content="<?= h(SITE_URL) ?>assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The cmd app icon: a ⌘ on a dark rounded square">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="<?= h($title) ?>">
<meta name="twitter:description" content="<?= h($description) ?>">
<meta name="twitter:image" content="<?= h(SITE_URL) ?>assets/og.png">
<style>
:root {
  /* The app's Pastel Dark theme (packages/ui/src/themes/pastel-dark.ts), on a
     background darker than the app's own #0a0b0c, so the screenshots sit on
     the page as windows. Dark only. */
  color-scheme: dark;
  --bg: #050506; --surface: #121314; --ink: #e0e4e8; --ink-2: #a4aab3; --ink-3: #7d838c;
  --line: #1f2124; --accent: #71bef2; --success: #a8cc8c; --warning: #eed9a0; --link: #8ad4f5; --accent-soft: #15283a; --on-accent: #121314;
  /* One type scale for the whole site: text at 14-15px, the title a little more. */
  --fs-xs: 12px; --fs-sm: 14px; --fs-base: 14px; --fs-lede: 15px; --fs-h2: 15px; --fs-h1: 20px;
  /* The app's --glide (packages/ui/src/tokens.css): fast at first, then a long settle. */
  --glide: linear(0 0%, 0.0016 0.6%, 0.0134 1.9%, 0.0442 3.6%, 0.0979 5.7%, 0.1735 8.1%, 0.2659 10.9%, 0.368 13.9%, 0.4724 17.2%, 0.5724 20.8%, 0.6633 24.6%, 0.742 28.7%, 0.8075 33%, 0.86 37.5%, 0.9006 42.2%, 0.9311 47.1%, 0.9533 52.3%, 0.969 57.6%, 0.9799 63.1%, 0.9872 68.8%, 0.992 74.7%, 0.9951 80.8%, 0.9971 87%, 0.9983 93.4%, 1 100%);
  --mono: ui-monospace, "SF Mono", Menlo, monospace;
  --sans: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: var(--fs-base)/1.7 var(--sans); }
main, header { max-width: 880px; margin: 0 auto; padding: 0 16px; }
main { padding-bottom: 8px; }
footer { display: flex; justify-content: center; padding: 48px 16px 40px; }
footer img { opacity: 0.3; transition: opacity 0.3s; }
footer img:hover { opacity: 0.85; }
header { display: flex; gap: 24px; align-items: baseline; padding-top: 20px; padding-bottom: 4px; font-size: var(--fs-base); }
header a { color: var(--ink-2); text-decoration: none; font-weight: 500; }
header a.current, header a:hover { color: var(--ink); }
header a.brand { font-family: var(--mono); font-weight: 700; color: var(--ink); }
a { color: var(--link); }
h1 { font-size: var(--fs-h1); line-height: 1.3; margin: 24px 0 6px; }
h2 { font-size: var(--fs-h2); margin: 36px 0 12px; }
p.lede { color: var(--ink-2); font-size: var(--fs-lede); margin: 0 0 18px; max-width: 60ch; }
code { font-family: var(--mono); font-size: 0.9em; color: var(--ink); }
/* A shortcut: a plain solid key, readable on the page and on a card. */
kbd { display: inline-block; min-width: 1.6em; padding: 0 0.4em; font: 0.92em/1.5 var(--sans); letter-spacing: 0.04em; text-align: center; color: var(--ink); background: color-mix(in srgb, var(--ink) 12%, transparent); border-radius: 4px; }
.muted { color: var(--ink-3); }
.nowrap { white-space: nowrap; }
.card { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; }
.card.scroll { overflow-x: auto; }
.note { margin-top: 24px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.tile .value { line-height: 1.4; }
.tile .label { color: var(--ink-2); font-size: var(--fs-sm); }
.tile .value { font-size: var(--fs-h1); font-weight: 600; font-variant-numeric: tabular-nums; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 8px; }
.grid2 h2 { margin-top: 28px; }
.bars { display: grid; grid-template-columns: minmax(64px, max-content) 1fr max-content; gap: 2px 10px; align-items: center; font-size: var(--fs-sm); }
.bars .track { display: block; height: 6px; }
.bars .fill { display: block; height: 100%; background: var(--accent); border-radius: 3px; min-width: 3px; }
.bars .n { font-variant-numeric: tabular-nums; color: var(--ink-2); text-align: right; }
.bars .k, td.tag { font-family: var(--mono); font-size: 0.92em; }
.chart { position: relative; height: 160px; }
.daily { display: flex; align-items: flex-end; gap: 3px; height: 136px; }
.daily .col { flex: 1; height: 100%; display: flex; align-items: flex-end; }
.daily .col span { display: block; width: 100%; background: var(--accent); border-radius: 3px 3px 0 0; min-height: 1px; }
.daily .col:hover span { background: var(--link); }
.axis { display: flex; justify-content: space-between; color: var(--ink-3); font-size: var(--fs-xs); margin-top: 4px; }
/* uPlot's (assets/charts.js): a hairline cursor and a tooltip over the bar. */
.chart .u-hz .u-cursor-x { border-right: 1px solid var(--ink-3); opacity: 0.5; }
.chart-tip { position: absolute; top: 0; z-index: 1; pointer-events: none; translate: -50% 0; white-space: nowrap;
  background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 2px 8px; font-size: var(--fs-xs); color: var(--ink-2); }
.chart-tip b { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; font-size: var(--fs-base); }
td, th { text-align: left; padding: 4px 12px 4px 0; border-bottom: 1px solid var(--line); white-space: nowrap; }
th { color: var(--ink-2); font-weight: 500; font-size: var(--fs-sm); }
td.num { font-variant-numeric: tabular-nums; }
tr:last-child td { border-bottom: 0; }
.tag { font-family: var(--mono); }
.pill { font-size: var(--fs-xs); color: var(--ink-2); border: 1px solid var(--line); border-radius: 99px; padding: 1px 7px; margin-left: 6px; }
.cta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; margin: 0 0 8px; }
.hero-shots { border-radius: 1.2% / 2%; } /* 18px window corners on the 1498×898 screenshots, at any size */
.hero-shots { display: grid; width: min(1400px, 100vw - 32px); margin-block: 48px; margin-inline: calc(50% - min(700px, 50vw - 16px)); } /* wider than main, centred on it */
.hero-shots > img, .hero-shots::after { grid-area: 1 / 1; } /* stacked in one cell */
.hero-shots img { display: block; width: 100%; height: auto; border-radius: inherit; opacity: 0; transition: opacity 0.9s ease; }
.hero-shots::after { content: ""; z-index: 1; border-radius: inherit; border: 1px solid rgb(255 255 255 / 0.16); pointer-events: none; } /* lightens the screenshot's own edge, whatever its colour */
.hero-shots img.on { opacity: 1; }
/* Revealed from a dark blur: only opacity, translate, scale and filter change, on their own
   layer while it runs (.revealing, dropped after), so it stays on the GPU. */
.hero-shots {
  transition: opacity 1.4s ease, translate 1.6s var(--glide), scale 1.6s var(--glide), filter 1.6s var(--glide);
}
.hero-shots.loading { opacity: 0; translate: 0 12px; scale: 0.985; filter: blur(40px) brightness(0.3); }
.hero-shots.loading, .hero-shots.revealing { will-change: opacity, translate, scale, filter; }
@media (prefers-reduced-motion: reduce) { .hero-shots.loading { translate: none; scale: none; filter: none; } }
.reqs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px 28px; margin: 0; font-size: var(--fs-sm); }
.reqs dt { color: var(--ink-3); }
.reqs dd { margin: 0; color: var(--ink); }
@media (max-width: 640px) { .reqs { grid-template-columns: repeat(2, 1fr); } }
hr { border: 0; border-top: 1px solid var(--line); margin: 40px 0; }
.why { margin-bottom: 0; }
.why h2 { margin-top: 0; }
.why .cols { columns: 2; column-gap: 36px; }
.why p { font-size: var(--fs-lede); color: var(--ink-2); margin: 0 0 14px; orphans: 2; widows: 2; text-wrap: pretty; }
.features { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px 28px; margin-bottom: 8px; }
.features h3 { font-size: var(--fs-base); font-weight: 500; margin: 0 0 2px; }
.features h3 .pill { font-weight: 400; vertical-align: 1px; }
.features p { font-size: var(--fs-sm); color: var(--ink-2); margin: 0; }
@media (max-width: 880px) { .features { grid-template-columns: repeat(2, 1fr); } } /* three lines a blurb at most */
@media (max-width: 640px) {
  main, header { padding-inline: 24px; }
  header { padding-top: 28px; gap: 4px 20px; flex-wrap: wrap; }
  h1 { margin-top: 28px; }
  p.lede { margin-bottom: 22px; }
  .hero-shots { width: calc(100vw - 48px); margin-inline: calc(50% - (50vw - 24px)); margin-block: 40px; }
  .why .cols { columns: 1; }
  hr { margin: 36px 0; }
  .features { grid-template-columns: 1fr; gap: 20px; }
  footer { padding: 56px 24px 48px; }
}
/* Buttons, on the app's --glide: hover eases in, a press sinks in fast and settles back slow. Primary
   brightens; secondary fills in behind its edge. */
.button {
  display: inline-flex; align-items: center; justify-content: center; padding: 9px 16px; border-radius: 8px;
  font-weight: 500; text-decoration: none; color: var(--on-accent); background: var(--accent);
  user-select: none; -webkit-tap-highlight-color: transparent;
  transition: background-color 0.5s var(--glide), box-shadow 0.5s var(--glide), color 0.5s var(--glide), scale 0.7s var(--glide);
}
.button:hover { background: color-mix(in srgb, var(--accent) 86%, white); }
.button:active { scale: 0.97; background: color-mix(in srgb, var(--accent) 85%, black); transition-duration: 0.15s; }
.button:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
.button.secondary { color: var(--ink); background: transparent; box-shadow: inset 0 0 0 1px var(--line); }
.button.secondary:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink-3) 70%, transparent); }
.button.secondary:active { background: color-mix(in srgb, var(--ink) 11%, transparent); box-shadow: inset 0 0 0 1px var(--ink-3); }
.button.small { padding: 4px 12px; font-size: var(--fs-sm); border-radius: 6px; }
.button.small:active { scale: 0.96; }
@media (prefers-reduced-motion: reduce) { .button, .button:active { scale: none; } }
.releases { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.releases li { display: grid; grid-template-columns: 5.5em 1fr auto 4.5em auto; align-items: center; gap: 16px; padding: 8px 10px 8px 14px; font-size: var(--fs-base); }
.releases li + li { border-top: 1px solid var(--line); }
.releases li.latest { background: var(--surface); }
.releases .tag { color: var(--ink); text-decoration: none; font-size: var(--fs-sm); }
.releases .tag:hover { color: var(--link); }
.releases time { color: var(--ink-3); font-variant-numeric: tabular-nums; }
.releases .size { color: var(--ink-3); font-variant-numeric: tabular-nums; text-align: right; }
.releases .pill { margin-left: 0; }
.pill.accent { color: var(--accent); border-color: var(--accent-soft); background: var(--accent-soft); }
.pill + .pill { margin-left: 4px; }
p.more { margin: 10px 0 0; font-size: var(--fs-base); }
p.more a { color: var(--ink-2); text-decoration: none; }
p.more a:hover { color: var(--link); }
/* The releases page: one entry per release, its notes from CHANGELOG.md. */
.release { padding: 4px 0 28px; border-bottom: 1px solid var(--line); scroll-margin-top: 16px; }
.release + .release { padding-top: 24px; }
.release:last-of-type { border-bottom: 0; }
.release.latest { margin: 8px -20px 0; padding: 20px 20px 24px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
.release.latest + .release { padding-top: 32px; }
.release .head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.release .head h2 { margin: 0; font-family: var(--mono); }
.release .head h2 a { color: inherit; text-decoration: none; }
.release .head time { color: var(--ink-3); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.release .head .button { margin-left: auto; }
.notes { max-width: 68ch; }
.notes > p:first-child { color: var(--ink-2); font-size: var(--fs-lede); margin: 10px 0 0; text-wrap: balance; } /* a summary breaks evenly, no one-word last line */
.notes h3 { font-size: var(--fs-sm); font-weight: 500; color: var(--ink-3); margin: 18px 0 6px; line-height: 1; }
/* The app's small Badge (packages/ui, .ui-badge[data-size="sm"]), a size up for the page's type. */
.badge { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; font: 600 var(--fs-xs)/1 var(--sans); color: var(--tone); border-radius: 9px; background: color-mix(in srgb, var(--tone) 14%, transparent); }
.badge[data-tone="accent"] { --tone: var(--accent); }
.badge[data-tone="success"] { --tone: var(--success); }
.badge[data-tone="warning"] { --tone: var(--warning); }
.badge[data-tone="neutral"] { color: var(--ink-3); background: color-mix(in srgb, var(--ink) 8%, transparent); }
.notes ul { margin: 0; padding-left: 18px; }
.notes li { margin: 3px 0; color: var(--ink-2); text-wrap: pretty; }
.notes li::marker { color: var(--ink-3); }
.notes strong { color: var(--ink); font-weight: 500; }
@media (max-width: 640px) {
  /* The one to get: full width at the bottom of its card, after its notes. */
  .release.latest { display: flex; flex-wrap: wrap; align-items: center; column-gap: 12px; }
  .release.latest .head { display: contents; }
  .release.latest .notes { flex-basis: 100%; }
  .release.latest .head .button { order: 1; flex-basis: 100%; justify-content: center; margin-top: 20px; }
  .release.latest { margin-inline: -12px; padding-inline: 12px; }
  .releases li { grid-template-columns: 5em 1fr 4.5em auto; gap: 12px; padding: 10px 10px 10px 14px; }
  .releases time { display: none; }
}
/* The plugins page: one catalogue of cards, filtered by a search and the three badges. */
.plugins-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin: 22px 0 14px; }
.plugins-bar input[type="search"] { flex: 1 1 220px; min-width: 0; height: 32px; padding: 0 12px; font: inherit; font-size: var(--fs-sm); color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 8px; transition: border-color 0.5s var(--glide); }
.plugins-bar input[type="search"]::placeholder { color: var(--ink-3); }
.plugins-bar input[type="search"]:focus-visible { outline: 2px solid var(--link); outline-offset: 1px; }
.filters { display: flex; flex-wrap: wrap; gap: 6px; }
.filters a { display: inline-flex; gap: 6px; align-items: baseline; padding: 3px 11px; font-size: var(--fs-sm); color: var(--ink-2); text-decoration: none; border: 1px solid var(--line); border-radius: 99px; transition: background-color 0.5s var(--glide), color 0.5s var(--glide); }
.filters a:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 6%, transparent); }
.filters a[aria-current="true"] { color: var(--ink); background: color-mix(in srgb, var(--ink) 11%, transparent); border-color: color-mix(in srgb, var(--ink-3) 70%, transparent); }
.filters a span { color: var(--ink-3); font-variant-numeric: tabular-nums; font-size: var(--fs-xs); }
.plugins { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.plugins > li[hidden] { display: none; }
.plugin { display: flex; flex-direction: column; gap: 10px; height: 100%; }
.plugin .top { display: grid; grid-template-columns: 36px 1fr; gap: 12px; align-items: start; }
.plugin .icon { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 8px; overflow: hidden; color: var(--ink); background: color-mix(in srgb, var(--ink) 8%, transparent); }
.plugin .icon .pi { width: 20px; height: 20px; }
.plugin .icon img.pi { width: 36px; height: 36px; object-fit: cover; }
.plugin .icon:has(img.pi) { background: none; }
.plugin h2, .plugin h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; margin: 0; font-size: var(--fs-base); font-weight: 600; line-height: 1.5; }
.plugin .blurb { margin: 0; color: var(--ink-2); font-size: var(--fs-sm); line-height: 1.5; text-wrap: pretty; }
.plugin .adds { margin: 0; color: var(--ink-3); font-size: var(--fs-sm); line-height: 1.5; }
.plugin .adds b { font-weight: 500; color: var(--ink-2); }
.plugin .meta { margin: 0; display: flex; flex-wrap: wrap; gap: 0 14px; color: var(--ink-3); font-size: var(--fs-sm); }
.plugin .meta a { color: var(--ink-2); text-decoration: none; }
.plugin .meta a:hover { color: var(--link); }
.plugin .perms { margin: 0; padding: 0; list-style: none; color: var(--ink-3); font-size: var(--fs-sm); line-height: 1.5; }
.plugin .perms li { position: relative; padding-left: 14px; }
.plugin .perms li::before { content: ""; position: absolute; left: 3px; top: 0.6em; width: 4px; height: 4px; border-radius: 50%; background: var(--warning); }
.plugin .perms li.none::before { background: var(--ink-3); }
.plugin .install { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: auto; padding-top: 2px; }
.plugin .cli { display: flex; align-items: center; gap: 2px; flex: 1 1 100%; min-width: 0; padding: 2px 4px 2px 10px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; font-size: var(--fs-sm); }
.plugin .cli code { flex: 1; min-width: 0; overflow-x: auto; white-space: nowrap; scrollbar-width: none; line-height: 1.8; }
.plugin .cli button { all: unset; cursor: pointer; padding: 0 8px; border-radius: 4px; color: var(--ink-3); font-size: var(--fs-xs); line-height: 22px; }
.plugin .cli button:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 8%, transparent); }
.plugin .cli button:focus-visible { outline: 2px solid var(--link); }
.plugin.empty { border-style: dashed; background: transparent; }
.plugin.empty h3 { font-weight: 500; }
.plugin.empty p { margin: 0; color: var(--ink-2); font-size: var(--fs-sm); }
.plugins-none { margin: 18px 0; color: var(--ink-3); }
.build { display: flex; flex-wrap: wrap; gap: 10px 24px; align-items: center; justify-content: space-between; margin-top: 36px; }
.build p { margin: 0; color: var(--ink-2); max-width: 56ch; }
</style>
</head>
<body>
<header>
<?php foreach ($nav as $href => $label): ?>
  <a href="/cmd/<?= $href ?>" class="<?= $href === '' ? 'brand' : '' ?> <?= $href === $current ? 'current' : '' ?>"><?= h($label) ?></a>
<?php endforeach ?>
  <a href="https://github.com/janoelze/cmd">GitHub</a>
  <a href="https://discord.gg/BVQjfAFpaS">Discord</a>
</header>
<main>
<?php
}

function page_end(): void
{
    ?>
</main>
<footer><img src="<?= h($GLOBALS['site_root'] ?? '') ?>assets/hack-the-planet.svg" width="105" height="14" alt="Hack the planet" title="Hack the planet!"></footer>
</body>
</html>
<?php
}

/**
 * A column per day ({day: n}), with the first day, the peak and the last day
 * under it; assets/charts.js draws it as a chart, $unit names a day's value in
 * its tooltip ("installs"). The columns stay without JS.
 */
function days(array $days, string $label, string $unit): void
{
    $max = max($days) ?: 1;
    echo '<div class="chart" data-days="' . h(json_encode($days)) . '" data-unit="' . h($unit) . '">';
    echo '<div class="daily" role="img" aria-label="' . h($label . ', ' . array_key_first($days) . ' to ' . array_key_last($days)) . '">';
    foreach ($days as $day => $n) {
        echo '<div class="col" title="' . h("$day: $n") . '"><span style="height:' . round($n / $max * 100, 1) . '%"></span></div>';
    }
    echo '</div><div class="axis"><span>' . h((string) array_key_first($days)) . '</span><span>peak ' . number_format(max($days)) . '</span><span>' . h((string) array_key_last($days)) . '</span></div></div>';
}

/**
 * Labelled horizontal bars, largest first. Rows are numbers, or
 * ['count' => n, 'share' => 0..1] to say what share of installs did it too.
 */
function bars(array $rows, string $empty = 'Nothing yet.'): void
{
    if (!$rows) {
        echo '<p class="muted">' . h($empty) . '</p>';
        return;
    }
    $n = fn($r) => is_array($r) ? $r['count'] : $r;
    uasort($rows, fn($a, $b) => $n($b) <=> $n($a));
    $max = max(array_map($n, $rows)) ?: 1;
    echo '<div class="bars">';
    foreach ($rows as $k => $r) {
        $w = round($n($r) / $max * 100, 1);
        $label = number_format($n($r)) . (is_array($r) ? ' <span class="muted">· ' . round($r['share'] * 100) . '% of installs</span>' : '');
        echo '<span class="k">' . h((string) $k) . '</span><span class="track"><span class="fill" style="width:' . $w . '%" title="' . h("$k: " . $n($r)) . '"></span></span><span class="n">' . $label . '</span>';
    }
    echo '</div>';
}
