<?php
// The plugins page: one catalogue of plugins (cmd's core windows and widgets, the plugins included
// with it, the community's) and, beside it, of themes (cmd's own and the community's): two kinds,
// switched with ?kind=themes. ?id=<id> (with ?kind=themes for a theme) is one entry's own page
// (_lib/plugin-page.php, _lib/theme-page.php). The search, the filters (?show= source, ?type= or
// ?look=) and the sort (?sort=) work without JavaScript; a script applies them live.
// Data: _lib/plugins.php. Style: _lib/plugins.css.

declare(strict_types=1);
require __DIR__ . '/../_lib/plugins.php';
require __DIR__ . '/../_lib/layout.php';

const SOURCES = ['builtin' => ['Built in', 'neutral'], 'included' => ['Included', 'accent'], 'community' => ['Community', 'success']];
const SORTS = ['source' => 'Source', 'name' => 'Name'];
/** Each plugin type: its glyph, what one is called, and its line under Explore. */
const TYPE_INFO = [
    'widgets' => ['squares-four', 'Widget', 'Agents, diffs, stats and music'],
    'windows' => ['app-window', 'Window', 'Terminal, browser, editor, files'],
    'commands' => ['command', 'Command', 'More for the palette'],
];
const LOOKS = ['dark' => 'Dark', 'light' => 'Light'];
const AUTHORING = 'https://github.com/janoelze/cmd/blob/master/packages/api/README.md';
const REGISTRY = 'https://github.com/janoelze/cmd-community';

$plugins = plugin_catalog();
$themes = theme_catalog();
$param = fn(string $k, array $ok, string $def) => isset($_GET[$k]) && is_string($_GET[$k]) && isset($ok[$_GET[$k]]) ? $_GET[$k] : $def;
$kind = $param('kind', ['themes' => 1], 'plugins');
$isThemes = $kind === 'themes';
$all = $isThemes ? $themes : $plugins;
$show = $param('show', SOURCES, '');
$type = $isThemes ? '' : $param('type', PLUGIN_TYPES, '');
$look = $isThemes ? $param('look', LOOKS, '') : '';
$sort = $param('sort', SORTS, 'source');
$q = isset($_GET['q']) && is_string($_GET['q']) ? trim(mb_substr($_GET['q'], 0, 80)) : '';
$id = isset($_GET['id']) && is_string($_GET['id']) ? $_GET['id'] : null;

/** What a card is searched by, lower case. */
function haystack(array $c): string
{
    $more = isset($c['appearance']) ? [$c['appearance']] : [...$c['windows'], ...$c['widgets'], ...$c['commands'], ...$c['settings']];
    return mb_strtolower(implode(' ', [$c['title'], $c['id'], $c['description'] ?? '', $c['author'] ?? '', ...$more]));
}

/** The list's URL with $over applied to the current filters; empty and default values are left out. */
function list_url(array $over = [], string $hash = '#catalogue'): string
{
    global $q, $show, $type, $look, $sort, $kind;
    $p = array_merge(['kind' => $kind, 'q' => $q, 'show' => $show, 'type' => $type, 'look' => $look, 'sort' => $sort], $over);
    $p = array_filter($p, fn($v, $k) => $v !== '' && !($k === 'sort' && $v === 'source') && !($k === 'kind' && $v === 'plugins'), ARRAY_FILTER_USE_BOTH);
    return './' . ($p ? '?' . http_build_query($p) : '') . $hash;
}

/** A Phosphor glyph for the page's own controls (drawn from the same sprite as the tiles). */
function glyph(string $name): string
{
    $GLOBALS['plugin_glyphs'][$name] = true;
    return '<svg class="glyph" aria-hidden="true"><use href="#g-' . $name . '"/></svg>';
}

function badge(array $c): string
{
    [$label, $tone] = SOURCES[$c['badge']];
    return '<span class="badge" data-tone="' . $tone . '">' . h($label) . '</span>';
}

function entry_url(array $c): string
{
    return isset($c['appearance']) ? './?kind=themes&id=' . rawurlencode($c['id']) : './?id=' . rawurlencode($c['id']);
}

$css = (string) file_get_contents(__DIR__ . '/../_lib/plugins.css');

if ($id !== null) {
    $entry = null;
    foreach ($all as $c) if ($c['id'] === $id) $entry = $c;
    require __DIR__ . '/../_lib/' . ($isThemes ? 'theme-page.php' : 'plugin-page.php');
    exit;
}

/**
 * The sidebar's filter groups for this kind: param => [heading, [value => [label, count, heading
 * of the list it shows]]]; '' is the group's "all". An entry is in a value when its data-<param>
 * (words) holds it; the page and the script judge the same way.
 */
$values = fn(array $c) => ['show' => [$c['badge']], 'type' => $c['types'] ?? [], 'look' => isset($c['appearance']) ? [$c['appearance']] : []];
$noun = $isThemes ? 'themes' : 'plugins';
$groups = ['show' => ['Source', ['' => ['All', 0, 'All ' . $noun]]]];
foreach (SOURCES as $k => [$label]) {
    if ($isThemes && $k === 'included') continue; // themes ship built in or come from the community
    $groups['show'][1][$k] = [$label, 0, ($k === 'builtin' ? 'Built-in' : $label) . ' ' . $noun];
}
$groups += $isThemes
    ? ['look' => ['Appearance', ['' => ['All', 0, 'All themes'], 'dark' => ['Dark', 0, 'Dark themes'], 'light' => ['Light', 0, 'Light themes']]]]
    : ['type' => ['Type', ['' => ['All types', 0, 'All plugins'], ...array_map(fn($l) => [$l, 0, $l], PLUGIN_TYPES)]]];
foreach ($all as $c) {
    foreach ($groups as $g => $_) {
        $groups[$g][1]['']['1']++;
        foreach ($values($c)[$g] as $v) if (isset($groups[$g][1][$v])) $groups[$g][1][$v][1]++;
    }
}
$current = ['show' => $show, 'type' => $type, 'look' => $look];
$matches = function (array $c) use ($groups, $current, $values, $q): bool {
    foreach ($groups as $g => $_) {
        if ($current[$g] !== '' && !in_array($current[$g], $values($c)[$g], true)) return false;
    }
    return $q === '' || str_contains(haystack($c), mb_strtolower($q));
};
$shown = array_filter($all, $matches);
$rank = ['community' => 0, 'included' => 1, 'builtin' => 2];
$ordered = $all;
if ($sort === 'name') usort($ordered, fn($a, $b) => strcasecmp($a['title'], $b['title']));
$communityCount = $groups['show'][1]['community'][1];
$filtered = array_filter($current, fn($v) => $v !== '');
$showEmpty = $communityCount === 0 && $q === '' && array_diff_key($filtered, ['show' => 1]) === [] && in_array($show, ['', 'community'], true);
$heading = function () use ($groups, $show, $isThemes, $type, $look): string {
    $second = $isThemes ? $look : $type;
    $g2 = $groups[$isThemes ? 'look' : 'type'][1];
    if ($second !== '') return $g2[$second][2] . ($show !== '' ? ' · ' . $groups['show'][1][$show][0] : '');
    return $groups['show'][1][$show][2];
};

/** Up to $n plugins with a glyph icon, in different hues where it can, community first; none of $skip. */
function showcase(array $cards, int $n, array &$skip = []): array
{
    $out = [];
    $hues = [];
    foreach ([true, false] as $distinct) {
        foreach ($cards as $c) {
            if (count($out) >= $n) break 2;
            if (!isset($c['icon']['name']) || isset($out[$c['id']]) || isset($skip[$c['id']])) continue;
            $hue = plugin_hue($c['id'])[0];
            if ($distinct && isset($hues[$hue])) continue;
            $hues[$hue] = true;
            $out[$c['id']] = $c;
        }
    }
    foreach ($out as $k => $_) $skip[$k] = true;
    return array_values($out);
}
/** Up to $n themes with a preview, alternating dark and light where it can, community first. */
function theme_showcase(array $themes, int $n): array
{
    $by = ['dark' => [], 'light' => []];
    foreach ($themes as $t) if ($t['preview']) $by[$t['appearance']][] = $t;
    $out = [];
    for ($i = 0; count($out) < $n && ($by['dark'] || $by['light']); $i++) {
        $pick = $i % 2 ? 'light' : 'dark';
        if (!$by[$pick]) $pick = $pick === 'dark' ? 'light' : 'dark';
        $out[] = array_shift($by[$pick]);
    }
    return $out;
}
$flankPlugins = showcase($plugins, 3);
$flankThemes = theme_showcase($themes, 3);
$flank = fn(int $i) => $i % 2 === 0 ? (isset($flankPlugins[intdiv($i, 2)]) ? plugin_tile($flankPlugins[intdiv($i, 2)]) : '') : (isset($flankThemes[intdiv($i, 2)]) ? theme_mock($flankThemes[intdiv($i, 2)], 'sm') : '');

page_start($isThemes ? 'cmd themes' : 'cmd plugins', 'Plugins and themes for cmd: widgets, windows and commands, and colours for all of it. What ships with cmd and what the community makes.', 'plugins/', true, $css, $isThemes ? 'plugins/?kind=themes' : null);
?>
<section class="hero">
  <div class="flank l"><?= $flank(0), $flank(1), $flank(2) ?></div>
  <div class="flank r"><?= $flank(3), $flank(4), $flank(5) ?></div>
  <h1>Plugins and themes for cmd</h1>
  <p>Plugins add widgets, windows and commands. Themes change its colours. Some ship with cmd, the rest come from the community.</p>
  <form class="search" method="get" action="./#catalogue" role="search" id="plugin-search">
    <label><?= glyph('magnifying-glass') ?>
      <input type="search" name="q" value="<?= h($q) ?>" placeholder="Search <?= $noun ?>" aria-label="Search <?= $noun ?>" autocomplete="off" spellcheck="false" aria-keyshortcuts="/ Meta+K">
      <kbd hidden>⌘K</kbd>
    </label>
<?php foreach (['kind' => $isThemes ? 'themes' : '', 'show' => $show, 'type' => $type, 'look' => $look, 'sort' => $sort === 'source' ? '' : $sort] as $k => $v): if ($v !== ''): ?>
    <input type="hidden" name="<?= $k ?>" value="<?= h($v) ?>">
<?php endif; endforeach ?>
    <noscript><button class="button secondary small" type="submit">Search</button></noscript>
  </form>
</section>

<section class="explore" id="explore" aria-labelledby="explore-h"<?= $q !== '' ? ' hidden' : '' ?>>
  <h2 id="explore-h">Explore</h2>
<?php $cardsExplore = [];
$used = [];
foreach (PLUGIN_TYPES as $t => $label) {
    $of = array_values(array_filter($plugins, fn($c) => in_array($t, $c['types'], true)));
    if (!$of) continue;
    $pair = showcase($of, 2, $used);
    foreach ($of as $c) if (count($pair) < 2 && !in_array($c, $pair, true)) $pair[] = $c; // few entries: any two, icons or not
    $cardsExplore[] = [list_url(['kind' => 'plugins', 'type' => $t, 'show' => '', 'look' => '', 'q' => '']), $label, TYPE_INFO[$t][2], implode('', array_map(fn($c) => plugin_tile($c), $pair)), !$isThemes && $type === $t];
}
if ($themes) {
    $pair = theme_showcase(array_slice($themes, count($flankThemes)), 2) ?: array_slice($themes, 0, 2);
    $cardsExplore[] = [list_url(['kind' => 'themes', 'type' => '', 'look' => '', 'show' => '', 'q' => '']), 'Themes', 'Colours for every window', implode('', array_map(fn($t) => theme_mock($t, 'sm'), $pair)), $isThemes];
} ?>
  <ul class="types" style="--n:<?= count($cardsExplore) ?>">
<?php foreach ($cardsExplore as [$href, $label, $line, $pair, $on]): ?>
    <li><a href="<?= h($href) ?>"<?= $on ? ' aria-current="page"' : '' ?>>
      <span><b><?= h($label) ?></b><small><?= h($line) ?></small></span>
      <span class="pair"><?= $pair ?></span>
    </a></li>
<?php endforeach ?>
  </ul>
</section>

<section class="catalogue" id="catalogue" aria-labelledby="results-title">
  <nav class="side" aria-label="Browse and filter">
    <h3 id="side-kind">Browse</h3>
    <ul aria-labelledby="side-kind" class="kinds">
      <li><a href="./#catalogue"<?= $isThemes ? '' : ' aria-current="page"' ?>><span class="l"><?= glyph('puzzle-piece') ?>Plugins</span> <span><?= count($plugins) ?></span></a></li>
      <li><a href="./?kind=themes#catalogue"<?= $isThemes ? ' aria-current="page"' : '' ?>><span class="l"><?= glyph('palette') ?>Themes</span> <span><?= count($themes) ?></span></a></li>
    </ul>
<?php foreach ($groups as $g => [$name, $opts]): ?>
    <h3 id="side-<?= $g ?>"><?= h($name) ?></h3>
    <ul aria-labelledby="side-<?= $g ?>">
<?php foreach ($opts as $v => [$label, $n, $head]): ?>
      <li><a href="<?= h(list_url([$g => $v])) ?>" data-group="<?= $g ?>" data-value="<?= h($v) ?>" data-heading="<?= h($head) ?>"<?= $current[$g] === $v ? ' aria-current="true"' : '' ?><?= $n ? '' : ' class="zero"' ?>><?= h($label) ?> <span><?= $n ?></span></a></li>
<?php endforeach ?>
    </ul>
<?php endforeach ?>
  </nav>

  <div class="results">
    <div class="results-head">
      <div>
        <h2 id="results-title" data-all="All <?= $noun ?>"><?= h($heading()) ?></h2>
        <p class="count" id="plugin-count" aria-live="polite"><?= count($shown) ?> <?= count($shown) === 1 ? 'result' : 'results' ?></p>
      </div>
      <form class="sort" method="get" action="./#catalogue" id="plugin-sort">
<?php foreach (['kind' => $isThemes ? 'themes' : '', 'q' => $q, 'show' => $show, 'type' => $type, 'look' => $look] as $k => $v): if ($v !== ''): ?>
        <input type="hidden" name="<?= $k ?>" value="<?= h($v) ?>">
<?php endif; endforeach ?>
        <label for="sort">Sort by</label>
        <select name="sort" id="sort">
<?php foreach (SORTS as $k => $label): ?>
          <option value="<?= $k ?>"<?= $sort === $k ? ' selected' : '' ?>><?= h($label) ?></option>
<?php endforeach ?>
        </select>
        <noscript><button class="button secondary small" type="submit">Sort</button></noscript>
      </form>
    </div>

    <ul class="cards<?= $isThemes ? ' themes' : '' ?>" id="plugin-list">
<?php if ($communityCount === 0): ?>
      <li class="empty" data-empty<?= $showEmpty ? '' : ' hidden' ?>><div>
<?php if ($isThemes): ?>
        <div><b>No community themes yet</b>
        <p>Yours could be the first. A theme is one file of colours: open a pull request that adds it to the index.</p></div>
<?php else: ?>
        <div><b>No community plugins yet</b>
        <p>Yours could be the first. Make one with <code>cmd plugin new</code>, pack it, and open a pull request that adds it to the index.</p></div>
<?php endif ?>
        <a class="button secondary small" href="<?= h(REGISTRY . ($isThemes ? '#submit-a-theme' : '#submit-a-plugin')) ?>">How to submit one</a>
      </div></li>
<?php endif ?>
<?php foreach ($ordered as $c):
    $data = '';
    foreach ($values($c) as $g => $vs) if (isset($groups[$g])) $data .= ' data-' . $g . '="' . h(implode(' ', $vs)) . '"'; ?>
      <li<?= $data ?> data-rank="<?= $rank[$c['badge']] ?>" data-title="<?= h(mb_strtolower($c['title'])) ?>" data-text="<?= h(haystack($c)) ?>"<?= $matches($c) ? '' : ' hidden' ?>>
<?php if ($isThemes): ?>
        <a href="<?= h(entry_url($c)) ?>"><?= theme_mock($c) ?><span class="tm"><span class="t"><b><?= h($c['title']) ?></b><span class="badge" data-tone="neutral"><?= LOOKS[$c['appearance']] ?></span></span><span class="by"><?= $c['badge'] === 'community' ? ($c['author'] ? 'by ' . h($c['author']) : 'Community') : 'Built in' ?></span></span></a>
<?php else: ?>
        <a href="<?= h(entry_url($c)) ?>"><?= plugin_tile($c) ?><span><span class="t"><b><?= h($c['title']) ?></b><?= $c['badge'] === 'builtin' ? '' : badge($c) ?></span><span class="d<?= $c['description'] ? '' : ' none' ?>"><?= h($c['description'] ?? 'No description.') ?></span></span></a>
<?php endif ?>
      </li>
<?php endforeach ?>
    </ul>
    <p class="none-match" id="plugin-none"<?= $shown || $showEmpty ? ' hidden' : '' ?>>Nothing matches. <a href="<?= $isThemes ? './?kind=themes#catalogue' : './#catalogue' ?>">Show everything</a></p>
  </div>
</section>

<section class="band">
  <div>
<?php if ($isThemes): ?>
    <h2>Make one</h2>
    <p>A theme is one <code>.json</code> file: the colours of the app, its terminals and its editor. It runs nothing, so it needs no permissions. Every community theme is reviewed before it is listed.</p>
<?php else: ?>
    <h2>Build one</h2>
    <p>A plugin is a folder with a <code>package.json</code>: widgets and windows in React, commands and settings. Every community plugin is reviewed before it is listed.</p>
    <ul class="steps">
      <li><code>cmd plugin new my-plugin</code> scaffolds one</li>
      <li><code>cmd plugin link .</code> loads it while you work</li>
      <li><code>cmd plugin pack</code> gets it ready to submit</li>
    </ul>
<?php endif ?>
  </div>
  <div class="actions">
<?php if (!$isThemes): ?>
    <a class="button small" href="<?= h(AUTHORING) ?>">Authoring guide</a>
<?php endif ?>
    <a class="button<?= $isThemes ? '' : ' secondary' ?> small" href="<?= h(REGISTRY . ($isThemes ? '#submit-a-theme' : '#submit-a-plugin')) ?>">Submit <?= $isThemes ? 'a theme' : 'a plugin' ?></a>
  </div>
</section>
<?= plugin_sprite() ?>

<script>
// Live search, filters and sort, and the / and ⌘K shortcuts; the page works without them.
(() => {
  const list = document.getElementById("plugin-list"), none = document.getElementById("plugin-none");
  const count = document.getElementById("plugin-count"), heading = document.getElementById("results-title");
  const explore = document.getElementById("explore"), sort = document.getElementById("sort");
  const input = document.querySelector("#plugin-search input[type=search]");
  const links = [...document.querySelectorAll(".side a[data-group]")];
  const groups = [...new Set(links.map((a) => a.dataset.group))];
  const items = [...list.children];
  const state = Object.fromEntries(groups.map((g) => [g, (links.find((a) => a.dataset.group === g && a.ariaCurrent === "true") || { dataset: { value: "" } }).dataset.value]));
  const kind = new URL(location.href).searchParams.get("kind") === "themes" ? "themes" : "";
  const href = (over) => {
    const u = new URL(location.href), p = { kind, q: input.value.trim(), ...state, sort: sort.value, ...over };
    u.search = ""; u.hash = "catalogue";
    for (const [k, v] of Object.entries(p)) if (v && !(k === "sort" && v === "source")) u.searchParams.set(k, v);
    return u;
  };
  const link = (g) => links.find((a) => a.dataset.group === g && a.dataset.value === state[g]);
  const apply = () => {
    const q = input.value.trim().toLowerCase();
    let n = 0;
    for (const li of items) {
      const ok = "empty" in li.dataset
        ? q === "" && groups.every((g) => !state[g] || (g === "show" && state[g] === "community"))
        : groups.every((g) => !state[g] || li.dataset[g].split(" ").includes(state[g])) && (!q || li.dataset.text.includes(q));
      li.hidden = !ok;
      if (ok && !("empty" in li.dataset)) n++;
    }
    none.hidden = n > 0 || items.some((li) => "empty" in li.dataset && !li.hidden);
    count.textContent = `${n} ${n === 1 ? "result" : "results"}`;
    const second = groups.find((g) => g !== "show");
    heading.textContent = state[second] ? link(second).dataset.heading + (state.show ? ` · ${link("show").firstChild.textContent.trim()}` : "") : link("show").dataset.heading;
    for (const a of links) { a.ariaCurrent = String(state[a.dataset.group] === a.dataset.value); a.href = href({ [a.dataset.group]: a.dataset.value }); }
    const order = [...items].sort((a, b) => "empty" in a.dataset ? -1 : "empty" in b.dataset ? 1
      : (sort.value === "source" ? a.dataset.rank - b.dataset.rank : 0) || a.dataset.title.localeCompare(b.dataset.title));
    if (order.some((li, i) => list.children[i] !== li)) list.append(...order);
    explore.hidden = q !== "";
    const u = href({}); u.hash = location.hash;
    history.replaceState(null, "", u);
  };
  input.addEventListener("input", apply);
  input.form.addEventListener("submit", (e) => { e.preventDefault(); document.getElementById("catalogue").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); });
  sort.addEventListener("change", apply);
  for (const a of links) a.addEventListener("click", (e) => { e.preventDefault(); state[a.dataset.group] = a.dataset.value; apply(); });
  document.querySelector("#plugin-search kbd").hidden = false;
  // An icon image that doesn't load leaves its tile empty instead of showing a broken image.
  for (const img of document.querySelectorAll(".tile.img img")) {
    const broken = () => img.parentElement.classList.add("broken");
    if (img.complete && !img.naturalWidth) broken(); else img.addEventListener("error", broken);
  }
  addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if ((e.key === "k" && e.metaKey) || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey)) { e.preventDefault(); input.focus(); input.select(); }
  });
  apply();
})();
</script>
<?php
page_end();
