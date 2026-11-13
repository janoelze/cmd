<?php
// The plugins page: one catalogue of what cmd does (its core windows), what comes included
// (built-in plugins) and what the community has built (the index, _lib/plugins.php). The list
// and its filters work without JavaScript (?q=…&show=…); a script filters it live.

declare(strict_types=1);
require __DIR__ . '/../_lib/plugins.php';
require __DIR__ . '/../_lib/layout.php';

const BADGES = ['builtin' => ['Built in', 'neutral'], 'included' => ['Included', 'accent'], 'community' => ['Community', 'success']];
const AUTHORING = 'https://github.com/janoelze/cmd/blob/master/packages/api/README.md';
const REGISTRY = 'https://github.com/janoelze/cmd/blob/master/registry/README.md#submit-a-plugin';

$all = plugin_catalog();
$counts = ['all' => count($all)];
foreach (array_keys(BADGES) as $b) $counts[$b] = count(array_filter($all, fn($c) => $c['badge'] === $b));
$show = isset($_GET['show']) && is_string($_GET['show']) && isset(BADGES[$_GET['show']]) ? $_GET['show'] : 'all';
$q = isset($_GET['q']) && is_string($_GET['q']) ? trim(mb_substr($_GET['q'], 0, 80)) : '';

/** What a card is searched by, lower case. */
function haystack(array $c): string
{
    return mb_strtolower(implode(' ', [$c['title'], $c['id'], $c['description'] ?? '', $c['author'] ?? '', ...$c['windows'], ...$c['widgets'], ...$c['commands'], ...$c['settings'], ...$c['themes']]));
}
function matches(array $c, string $show, string $q): bool
{
    return ($show === 'all' || $c['badge'] === $show) && ($q === '' || str_contains(haystack($c), mb_strtolower($q)));
}
$shown = array_filter($all, fn($c) => matches($c, $show, $q));
$noCommunity = $counts['community'] === 0;
$showEmpty = $noCommunity && $q === '' && in_array($show, ['all', 'community'], true);

/** "Widgets: A · B" per kind the card contributes. */
function adds(array $c): string
{
    $out = [];
    if ($c['badge'] === 'builtin' && $c['widgets'] === [$c['title']]) return ''; // "Widgets Timer" under Timer says nothing
    foreach (['windows' => 'Windows', 'widgets' => 'Widgets', 'commands' => 'Commands', 'settings' => 'Settings', 'themes' => 'Themes'] as $k => $label) {
        if ($c[$k]) $out[] = '<b>' . $label . '</b> ' . h(implode(' · ', $c[$k]));
    }
    return implode('<br>', $out);
}

function filter_url(string $show, string $q): string
{
    $p = array_filter(['q' => $q, 'show' => $show === 'all' ? '' : $show]);
    return './' . ($p ? '?' . http_build_query($p) : '');
}

page_start('cmd plugins', 'Everything cmd can show you: its own windows, the plugins that come with it and the ones the community builds.', 'plugins/');
?>
<h1>Plugins</h1>
<p class="lede">Windows, widgets, commands and themes in one catalogue: what cmd does on its own, what comes included, and what the community has built.</p>
<p class="lede">A plugin adds to cmd the way an extension adds to an editor: a widget for your workspace, a window type, commands in the palette, settings, a theme. Install one from the Widget Library or with <code>cmd plugin install</code>. Plugins run with cmd's full access to your Mac, so install only what you trust. Every community plugin is reviewed before it is listed, and says what it does before you install it.</p>

<form class="plugins-bar" method="get" action="./" role="search" id="plugin-search">
  <input type="search" name="q" value="<?= h($q) ?>" placeholder="Search plugins" aria-label="Search plugins" autocomplete="off">
  <?php if ($show !== 'all'): ?><input type="hidden" name="show" value="<?= h($show) ?>"><?php endif ?>
  <noscript><button class="button secondary small" type="submit">Search</button></noscript>
  <nav class="filters" aria-label="Filter by badge">
<?php foreach (['all' => 'All'] + array_map(fn($b) => $b[0], BADGES) as $k => $label): ?>
    <a href="<?= h(filter_url($k, $q)) ?>" data-show="<?= h($k) ?>"<?= $show === $k ? ' aria-current="true"' : '' ?>><?= h($label) ?> <span><?= $counts[$k] ?></span></a>
<?php endforeach ?>
  </nav>
</form>

<ul class="plugins" id="plugin-list">
<?php if ($showEmpty): ?>
  <li data-badge="community-empty"><div class="card plugin empty">
    <h3>No community plugins yet</h3>
    <p>Yours could be the first. Make one with <code>cmd plugin new</code>, pack it, and open a pull request that adds it to the index. <a href="<?= h(REGISTRY) ?>">The steps are in the registry's README</a>.</p>
  </div></li>
<?php endif ?>
<?php foreach ($all as $i => $c):
    [$label, $tone] = BADGES[$c['badge']];
    $isShown = isset($shown[$i]);
    $cmd = 'cmd plugin install ' . $c['id'];
?>
  <li data-badge="<?= h($c['badge']) ?>" data-text="<?= h(haystack($c)) ?>"<?= $isShown ? '' : ' hidden' ?>>
    <article class="card plugin">
      <div class="top">
        <span class="icon"><?= plugin_icon_html($c) ?></span>
        <div>
          <h3><?= h($c['title']) ?> <span class="badge" data-tone="<?= h($tone) ?>"><?= h($label) ?></span></h3>
          <?php if ($c['description']): ?><p class="blurb"><?= h($c['description']) ?></p><?php endif ?>
        </div>
      </div>
<?php if ($adds = adds($c)): ?>
      <p class="adds"><?= $adds ?></p>
<?php endif ?>
<?php if ($c['badge'] === 'community'): ?>
      <p class="meta"><?php if ($c['author']): ?><span>by <?= h($c['author']) ?></span><?php endif ?><span>v<?= h($c['version']) ?></span><a href="<?= h($c['repo']) ?>" rel="noopener">Repository</a></p>
      <ul class="perms" aria-label="Permissions it asks for">
<?php foreach ($c['permissions'] as $k): ?>
        <li><?= h(PLUGIN_PERMISSIONS[$k]) ?></li>
<?php endforeach ?>
<?php if (!$c['permissions']): ?>
        <li class="none">Says it needs no permissions.</li>
<?php endif ?>
      </ul>
      <div class="install">
        <a class="button small" href="cmd://plugin/<?= h(rawurlencode($c['id'])) ?>">Open in cmd</a>
        <span class="cli"><code><?= h($cmd) ?></code></span>
      </div>
<?php endif ?>
    </article>
  </li>
<?php endforeach ?>
</ul>
<p class="plugins-none muted" id="plugin-none"<?= $shown || $showEmpty ? ' hidden' : '' ?>>Nothing matches. <a href="./">Show everything</a>.</p>

<section class="card build">
  <p><strong>Build one.</strong> <code>cmd plugin new my-plugin</code> scaffolds a plugin with a widget, a command and a setting. <code>cmd plugin link .</code> loads it while you work.</p>
  <a class="button secondary small" href="<?= h(AUTHORING) ?>">Authoring guide</a>
</section>

<script>
// Live filtering and copy buttons; the page works without them.
(() => {
  const list = document.getElementById("plugin-list"), none = document.getElementById("plugin-none");
  const input = document.querySelector("#plugin-search input[type=search]");
  const links = [...document.querySelectorAll(".filters a")];
  const items = [...list.children];
  let show = (links.find((a) => a.ariaCurrent === "true") || links[0]).dataset.show;
  const apply = () => {
    const q = input.value.trim().toLowerCase();
    let n = 0;
    for (const li of items) {
      const badge = li.dataset.badge;
      const ok = badge === "community-empty"
        ? q === "" && (show === "all" || show === "community")
        : (show === "all" || badge === show) && (q === "" || li.dataset.text.includes(q));
      li.hidden = !ok;
      if (ok) n++;
    }
    none.hidden = n > 0;
    for (const a of links) {
      a.ariaCurrent = a.dataset.show === show ? "true" : "false";
      const u = new URL(a.href, location.href);
      q ? u.searchParams.set("q", input.value.trim()) : u.searchParams.delete("q");
      a.href = u;
    }
    const u = new URL(location.href);
    q ? u.searchParams.set("q", input.value.trim()) : u.searchParams.delete("q");
    show === "all" ? u.searchParams.delete("show") : u.searchParams.set("show", show);
    history.replaceState(null, "", u);
  };
  input.addEventListener("input", apply);
  input.form.addEventListener("submit", (e) => e.preventDefault());
  for (const a of links) a.addEventListener("click", (e) => { e.preventDefault(); show = a.dataset.show; apply(); });
  for (const cli of document.querySelectorAll(".plugin .cli")) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "Copy"; b.setAttribute("aria-label", "Copy the install command");
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(cli.querySelector("code").textContent); b.textContent = "Copied"; }
      catch { const r = document.createRange(); r.selectNodeContents(cli.querySelector("code")); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = "Select"; }
      setTimeout(() => (b.textContent = "Copy"), 1600);
    };
    cli.append(b);
  }
  apply();
})();
</script>
<?php
page_end();
