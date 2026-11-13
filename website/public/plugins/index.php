<?php
// The plugins page: one catalogue of what cmd does (its core windows and widgets), what comes
// included (built-in plugins) and what the community has built (the index, _lib/plugins.php).
// ?id=<id> is one entry's own page. The search, the filters (?show= source, ?type=) and the sort
// (?sort=) work without JavaScript; a script applies them live. Style: _lib/plugins.css.

declare(strict_types=1);
require __DIR__ . '/../_lib/plugins.php';
require __DIR__ . '/../_lib/layout.php';

const SOURCES = ['builtin' => ['Built in', 'neutral'], 'included' => ['Included', 'accent'], 'community' => ['Community', 'success']];
const SORTS = ['source' => 'Source', 'name' => 'Name'];
/** Each type: the glyph for it, what it is called for one thing ("Widget"), and its line on the page. */
const TYPE_INFO = [
    'widgets' => ['squares-four', 'Widget', 'Agents, diffs, stats and music'],
    'windows' => ['app-window', 'Window', 'Terminal, browser, editor, files'],
    'themes' => ['palette', 'Theme', 'Colours for every window'],
    'commands' => ['command', 'Command', 'More for the palette'],
];
const AUTHORING = 'https://github.com/janoelze/cmd/blob/master/packages/api/README.md';
const REGISTRY = 'https://github.com/janoelze/cmd/blob/master/registry/README.md#submit-a-plugin';

$all = plugin_catalog();
$param = fn(string $k, array $ok, string $def) => isset($_GET[$k]) && is_string($_GET[$k]) && isset($ok[$_GET[$k]]) ? $_GET[$k] : $def;
$show = $param('show', SOURCES, 'all');
$type = $param('type', PLUGIN_TYPES, '');
$sort = $param('sort', SORTS, 'source');
$q = isset($_GET['q']) && is_string($_GET['q']) ? trim(mb_substr($_GET['q'], 0, 80)) : '';
$id = isset($_GET['id']) && is_string($_GET['id']) ? $_GET['id'] : null;

/** What a card is searched by, lower case. */
function haystack(array $c): string
{
    return mb_strtolower(implode(' ', [$c['title'], $c['id'], $c['description'] ?? '', $c['author'] ?? '', ...$c['windows'], ...$c['widgets'], ...$c['commands'], ...$c['settings'], ...$c['themes']]));
}

/** The list's URL with $over applied to the current filters; defaults are left out. */
function list_url(array $over = [], string $hash = '#catalogue'): string
{
    global $q, $show, $type, $sort;
    $p = array_merge(['q' => $q, 'show' => $show, 'type' => $type, 'sort' => $sort], $over);
    $p = array_filter($p, fn($v, $k) => $v !== '' && !($k === 'show' && $v === 'all') && !($k === 'sort' && $v === 'source'), ARRAY_FILTER_USE_BOTH);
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
    return './?id=' . rawurlencode($c['id']);
}

$entry = null;
if ($id !== null) {
    foreach ($all as $c) if ($c['id'] === $id) $entry = $c;
}
$css = (string) file_get_contents(__DIR__ . '/../_lib/plugins.css');

if ($id !== null) {
    require __DIR__ . '/../_lib/plugin-page.php';
    exit;
}

$counts = ['all' => count($all)] + array_fill_keys(array_keys(SOURCES), 0) + array_fill_keys(array_keys(PLUGIN_TYPES), 0);
foreach ($all as $c) {
    $counts[$c['badge']]++;
    foreach ($c['types'] as $t) $counts[$t]++;
}
$matches = fn(array $c) => ($show === 'all' || $c['badge'] === $show) && ($type === '' || in_array($type, $c['types'], true)) && ($q === '' || str_contains(haystack($c), mb_strtolower($q)));
$shown = array_filter($all, $matches);
$rank = ['community' => 0, 'included' => 1, 'builtin' => 2];
$ordered = $all;
if ($sort === 'name') usort($ordered, fn($a, $b) => strcasecmp($a['title'], $b['title']));
$showEmpty = $counts['community'] === 0 && $q === '' && $type === '' && in_array($show, ['all', 'community'], true);

/** Up to $n entries with a glyph icon, in different hues where it can, community first; none of $skip. */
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
$flank = showcase($all, 6);
$title = fn() => $type ? PLUGIN_TYPES[$type] . ($show !== 'all' ? ' · ' . SOURCES[$show][0] : '') : ($show !== 'all' ? SOURCES[$show][0] : 'All plugins');

page_start('cmd plugins', 'Widgets, windows, themes and commands for cmd: what ships with it and what the community builds.', 'plugins/', true, $css);
?>
<section class="hero">
  <div class="flank l"><?php foreach (array_slice($flank, 0, 3) as $c) echo plugin_tile($c) ?></div>
  <div class="flank r"><?php foreach (array_slice($flank, 3, 3) as $c) echo plugin_tile($c) ?></div>
  <h1>Widgets, windows and themes for cmd</h1>
  <p>What ships with cmd and what the community builds. Add one from the Library, or with <code>cmd plugin install</code>.</p>
  <form class="search" method="get" action="./#catalogue" role="search" id="plugin-search">
    <label><?= glyph('magnifying-glass') ?>
      <input type="search" name="q" value="<?= h($q) ?>" placeholder="Search plugins" aria-label="Search plugins" autocomplete="off" spellcheck="false" aria-keyshortcuts="/ Meta+K">
      <kbd hidden>⌘K</kbd>
    </label>
<?php foreach (['show' => $show === 'all' ? '' : $show, 'type' => $type, 'sort' => $sort === 'source' ? '' : $sort] as $k => $v): if ($v !== ''): ?>
    <input type="hidden" name="<?= $k ?>" value="<?= h($v) ?>">
<?php endif; endforeach ?>
    <noscript><button class="button secondary small" type="submit">Search</button></noscript>
  </form>
</section>

<section class="explore" id="explore" aria-labelledby="explore-h"<?= $q !== '' ? ' hidden' : '' ?>>
  <h2 id="explore-h">Explore by type</h2>
  <ul class="types" style="--n:<?= count(array_filter(array_keys(PLUGIN_TYPES), fn($t) => $counts[$t] > 0)) ?>">
<?php $used = [];
foreach (PLUGIN_TYPES as $t => $label): if (!$counts[$t]) continue;
    $of = array_values(array_filter($all, fn($c) => in_array($t, $c['types'], true)));
    $pair = showcase($of, 2, $used);
    foreach ($of as $c) if (count($pair) < 2 && !in_array($c, $pair, true)) $pair[] = $c; // a type of few entries: any two, icons or not ?>
    <li><a href="<?= h(list_url(['type' => $t, 'show' => 'all', 'q' => ''])) ?>" data-type="<?= $t ?>">
      <span><b><?= h($label) ?></b><small><?= h(TYPE_INFO[$t][2]) ?></small></span>
      <span class="pair"><?php foreach ($pair as $c) echo plugin_tile($c) ?></span>
    </a></li>
<?php endforeach ?>
  </ul>
</section>

<section class="catalogue" id="catalogue" aria-labelledby="results-title">
  <nav class="side" aria-label="Filter plugins">
    <h3 id="side-source">Source</h3>
    <ul aria-labelledby="side-source">
<?php foreach (['all' => 'All'] + array_map(fn($s) => $s[0], SOURCES) as $k => $label): ?>
      <li><a href="<?= h(list_url(['show' => $k])) ?>" data-show="<?= $k ?>"<?= $show === $k ? ' aria-current="true"' : '' ?><?= $counts[$k] ? '' : ' class="zero"' ?>><?= h($label) ?> <span><?= $counts[$k] ?></span></a></li>
<?php endforeach ?>
    </ul>
    <h3 id="side-type">Type</h3>
    <ul aria-labelledby="side-type">
      <li><a href="<?= h(list_url(['type' => ''])) ?>" data-type=""<?= $type === '' ? ' aria-current="true"' : '' ?>>All types <span><?= $counts['all'] ?></span></a></li>
<?php foreach (PLUGIN_TYPES as $k => $label): ?>
      <li><a href="<?= h(list_url(['type' => $k])) ?>" data-type="<?= $k ?>"<?= $type === $k ? ' aria-current="true"' : '' ?><?= $counts[$k] ? '' : ' class="zero"' ?>><?= h($label) ?> <span><?= $counts[$k] ?></span></a></li>
<?php endforeach ?>
    </ul>
  </nav>

  <div class="results">
    <div class="results-head">
      <div>
        <h2 id="results-title"><?= h($title()) ?></h2>
        <p class="count" id="plugin-count" aria-live="polite"><?= count($shown) ?> <?= count($shown) === 1 ? 'result' : 'results' ?></p>
      </div>
      <form class="sort" method="get" action="./#catalogue" id="plugin-sort">
<?php foreach (['q' => $q, 'show' => $show === 'all' ? '' : $show, 'type' => $type] as $k => $v): if ($v !== ''): ?>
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

    <ul class="cards" id="plugin-list">
<?php if ($counts['community'] === 0): ?>
      <li class="empty" data-source="community-empty"<?= $showEmpty ? '' : ' hidden' ?>><div>
        <div><b>No community plugins yet</b>
        <p>Yours could be the first. Make one with <code>cmd plugin new</code>, pack it, and open a pull request that adds it to the index.</p></div>
        <a class="button secondary small" href="<?= h(REGISTRY) ?>">How to submit one</a>
      </div></li>
<?php endif ?>
<?php foreach ($ordered as $c): ?>
      <li data-source="<?= h($c['badge']) ?>" data-types="<?= h(implode(' ', $c['types'])) ?>" data-rank="<?= $rank[$c['badge']] ?>" data-title="<?= h(mb_strtolower($c['title'])) ?>" data-text="<?= h(haystack($c)) ?>"<?= $matches($c) ? '' : ' hidden' ?>>
        <a href="<?= h(entry_url($c)) ?>"><?= plugin_tile($c) ?><span><span class="t"><b><?= h($c['title']) ?></b><?= $c['badge'] === 'builtin' ? '' : badge($c) ?></span><span class="d<?= $c['description'] ? '' : ' none' ?>"><?= h($c['description'] ?? 'No description.') ?></span></span></a>
      </li>
<?php endforeach ?>
    </ul>
    <p class="none-match" id="plugin-none"<?= $shown || $showEmpty ? ' hidden' : '' ?>>Nothing matches. <a href="./#catalogue">Show everything</a></p>
  </div>
</section>

<section class="band">
  <div>
    <h2>Build one</h2>
    <p>A plugin is a folder with a <code>package.json</code>: widgets and windows in React, commands, settings, themes. Every community plugin is reviewed before it is listed.</p>
    <ul class="steps">
      <li><code>cmd plugin new my-plugin</code> scaffolds one</li>
      <li><code>cmd plugin link .</code> loads it while you work</li>
      <li><code>cmd plugin pack</code> gets it ready to submit</li>
    </ul>
  </div>
  <div class="actions">
    <a class="button small" href="<?= h(AUTHORING) ?>">Authoring guide</a>
    <a class="button secondary small" href="<?= h(REGISTRY) ?>">Submit a plugin</a>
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
  const sources = [...document.querySelectorAll(".side a[data-show]")], types = [...document.querySelectorAll(".side a[data-type]")];
  const items = [...list.children];
  const label = (a) => a.firstChild.textContent.trim();
  const state = {
    show: (sources.find((a) => a.ariaCurrent === "true") || sources[0]).dataset.show,
    type: (types.find((a) => a.ariaCurrent === "true") || types[0]).dataset.type,
  };
  const href = (over) => {
    const u = new URL(location.href), p = { q: input.value.trim(), show: state.show, type: state.type, sort: sort.value, ...over };
    u.search = ""; u.hash = "catalogue";
    for (const [k, v] of Object.entries(p)) if (v && !(k === "show" && v === "all") && !(k === "sort" && v === "source")) u.searchParams.set(k, v);
    return u;
  };
  const apply = () => {
    const q = input.value.trim().toLowerCase();
    let n = 0;
    for (const li of items) {
      const src = li.dataset.source;
      const ok = src === "community-empty"
        ? q === "" && state.type === "" && (state.show === "all" || state.show === "community")
        : (state.show === "all" || src === state.show) && (!state.type || li.dataset.types.split(" ").includes(state.type)) && (!q || li.dataset.text.includes(q));
      li.hidden = !ok;
      if (ok && src !== "community-empty") n++;
    }
    const empty = items.some((li) => li.dataset.source === "community-empty" && !li.hidden);
    none.hidden = n > 0 || empty;
    count.textContent = `${n} ${n === 1 ? "result" : "results"}`;
    const t = types.find((a) => a.dataset.type === state.type), s = sources.find((a) => a.dataset.show === state.show);
    heading.textContent = state.type ? label(t) + (state.show !== "all" ? ` · ${label(s)}` : "") : state.show !== "all" ? label(s) : "All plugins";
    for (const a of sources) { a.ariaCurrent = String(a.dataset.show === state.show); a.href = href({ show: a.dataset.show }); }
    for (const a of types) { a.ariaCurrent = String(a.dataset.type === state.type); a.href = href({ type: a.dataset.type }); }
    const order = [...items].sort((a, b) => a.dataset.source === "community-empty" ? -1 : b.dataset.source === "community-empty" ? 1
      : (sort.value === "source" ? a.dataset.rank - b.dataset.rank : 0) || a.dataset.title.localeCompare(b.dataset.title));
    if (order.some((li, i) => list.children[i] !== li)) list.append(...order);
    explore.hidden = q !== "";
    const u = href({}); u.hash = location.hash;
    history.replaceState(null, "", u);
  };
  input.addEventListener("input", apply);
  input.form.addEventListener("submit", (e) => { e.preventDefault(); document.getElementById("catalogue").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); });
  sort.addEventListener("change", apply);
  for (const a of sources) a.addEventListener("click", (e) => { e.preventDefault(); state.show = a.dataset.show; apply(); });
  for (const a of types) a.addEventListener("click", (e) => { e.preventDefault(); state.type = a.dataset.type; apply(); });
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
