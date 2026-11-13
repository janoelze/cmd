<?php
// One catalogue entry's page (plugins/?id=<id>), included by plugins/index.php with $entry (null:
// no such id), $all and $css: its icon, title and description, how to add it, what it adds and,
// for a community plugin, what it says it does; then related entries and a breadcrumb.

declare(strict_types=1);

if ($entry === null) {
    http_response_code(404);
    page_start('cmd plugins', 'Widgets, windows, themes and commands for cmd.', 'plugins/', true, $css);
    ?>
<section class="missing">
  <h1>No plugin with that id</h1>
  <p>It may have been renamed or taken out of the index.</p>
  <p><a class="button secondary small" href="./">All plugins</a></p>
</section>
<?php
    page_end();
    return;
}

$c = $entry;
$community = $c['badge'] === 'community';
$primary = $c['types'][0] ?? null;

/** The breadcrumb: Plugins › Type › Title, each part a link to the list. */
$crumbs = function (string $where) use ($c, $primary): void {
    ?>
<nav class="crumbs <?= $where ?>" aria-label="Breadcrumb"><ol>
  <li><a href="./">Plugins</a></li>
<?php if ($primary): ?>
  <li><a href="<?= h('./?type=' . $primary . '#catalogue') ?>"><?= h(PLUGIN_TYPES[$primary]) ?></a></li>
<?php endif ?>
  <li aria-current="page"><?= h($c['title']) ?></li>
</ol></nav>
<?php
};

/** What it adds, one row each: [glyph, name, kind]. A built-in widget's widget is the entry itself. */
$adds = [];
foreach ($c['widgets'] as $w) $adds[] = ['squares-four', $w, 'Widget, in the Library'];
if ($c['badge'] === 'builtin' && !$c['widgets']) $adds[] = ['app-window', $c['title'], 'Window type'];
foreach ($c['windows'] as $w) $adds[] = ['app-window', $w, 'Window or widget, in the Library'];
foreach ($c['commands'] as $w) $adds[] = ['command', $w, 'Command, in the palette'];
foreach ($c['settings'] as $w) $adds[] = ['sliders-horizontal', $w, 'Setting, in Settings → Plugins'];
foreach ($c['themes'] as $w) $adds[] = ['palette', $w, 'Theme, in Settings → Appearance'];

/** Up to 9 others: the same type first, then the same source; each scored, then by title. */
$related = [];
foreach ($all as $o) {
    if ($o['id'] === $c['id']) continue;
    $score = (array_intersect($o['types'], $c['types']) ? 2 : 0) + ($o['badge'] === $c['badge'] ? 1 : 0);
    if ($score > 0) $related[] = [$score, $o];
}
usort($related, fn($a, $b) => $b[0] <=> $a[0] ?: strcasecmp($a[1]['title'], $b[1]['title']));
$related = array_slice(array_column($related, 1), 0, 9);

$repoLabel = $c['repo'] ? preg_replace('#^https://(www\.)?(github\.com/)?#', '', $c['repo']) : null;
$install = 'cmd plugin install ' . $c['id'];

page_start($c['title'] . ' · cmd plugins', $c['description'] ?? ($c['title'] . ', a plugin for cmd.'), 'plugins/', true, $css, 'plugins/?id=' . rawurlencode($c['id']));
$crumbs('top');
?>
<div class="d-head">
  <?= plugin_tile($c, 'lg') ?>
  <div>
    <h1><?= h($c['title']) ?></h1>
    <p class="by"><?php if ($community && $c['author']): ?><span>by <?= h($c['author']) ?></span><?php elseif (!$community): ?><span>by cmd</span><?php endif ?><?= badge($c) ?></p>
  </div>
</div>
<?php if ($c['description']): ?>
<p class="d-lede"><?= h($c['description']) ?></p>
<?php endif ?>
<div class="d-actions">
<?php if ($community): ?>
  <a class="button" href="cmd://plugin/<?= h(rawurlencode($c['id'])) ?>">Add to cmd</a>
  <div class="cli"><code><?= h($install) ?></code></div>
<?php else: ?>
  <span class="ships"><?= glyph('check-circle') ?>Ships with cmd</span>
  <span>Nothing to install<?= in_array('widgets', $c['types'], true) ? ': add it from the Library.' : '.' ?></span>
<?php endif ?>
</div>

<div class="d-cols">
  <section class="d-main" aria-labelledby="overview">
    <h2 id="overview">Overview</h2>
<?php if ($adds): ?>
    <h3>What it adds</h3>
    <ul class="adds">
<?php foreach ($adds as [$g, $name, $kind]): ?>
      <li><span class="k"><?= glyph($g) ?></span><span><b><?= h($name) ?></b><small><?= h($kind) ?></small></span></li>
<?php endforeach ?>
    </ul>
<?php endif ?>
<?php if ($community): ?>
    <h3>What it says it does</h3>
    <ul class="perms">
<?php foreach ($c['permissions'] as $k): ?>
      <li><?= glyph('warning-circle') ?><?= h(PLUGIN_PERMISSIONS[$k]) ?></li>
<?php endforeach ?>
<?php if (!$c['permissions']): ?>
      <li class="none"><?= glyph('check-circle') ?>Says it needs no permissions.</li>
<?php endif ?>
    </ul>
    <p class="trust">This is what the author says, checked in review before it was listed. Plugins run with cmd's full access to your Mac, so install only what you trust.</p>
<?php else: ?>
    <h3>Where it comes from</h3>
    <p><?= $c['badge'] === 'included' ? 'A plugin that comes with cmd. Turn it off in the Library if you don\'t use it.' : 'Part of cmd itself, updated with every release.' ?></p>
<?php endif ?>
  </section>

  <aside class="d-side">
    <section aria-labelledby="about">
      <h2 id="about">About</h2>
<?php if ($community): ?>
      <p>A community plugin, reviewed before it was listed.</p>
<?php endif ?>
<?php if ($c['types']): ?>
      <ul class="chips" aria-label="Types">
<?php foreach ($c['types'] as $t): ?>
        <li><a href="<?= h('./?type=' . $t . '#catalogue') ?>"><?= glyph(TYPE_INFO[$t][0]) ?><?= h(PLUGIN_TYPES[$t]) ?></a></li>
<?php endforeach ?>
      </ul>
<?php endif ?>
    </section>
    <section aria-labelledby="details">
      <h2 id="details">Details</h2>
      <dl class="facts">
<?php if ($c['version']): ?>
        <dt>Version</dt><dd><?= h($c['version']) ?></dd>
<?php endif ?>
<?php if ($c['author']): ?>
        <dt>Author</dt><dd><?= h($c['author']) ?></dd>
<?php endif ?>
<?php if ($c['repo']): ?>
        <dt>Repository</dt><dd><a href="<?= h($c['repo']) ?>" rel="noopener"><?= h($repoLabel) ?></a></dd>
<?php endif ?>
<?php if ($c['api']): ?>
        <dt>Works with</dt><dd><?= h($c['api']) ?></dd>
<?php endif ?>
        <dt>Source</dt><dd><a href="<?= h('./?show=' . $c['badge'] . '#catalogue') ?>"><?= h(SOURCES[$c['badge']][0]) ?></a></dd>
        <dt>ID</dt><dd><code><?= h($c['id']) ?></code></dd>
      </dl>
    </section>
  </aside>
</div>

<?php if ($related): ?>
<section class="related" aria-labelledby="related">
  <h2 id="related">Related</h2>
  <ul class="rel">
<?php foreach ($related as $o): ?>
    <li><a href="<?= h('./?id=' . rawurlencode($o['id'])) ?>"><?= plugin_tile($o, 'xl') ?><span><b><?= h($o['title']) ?></b><span><?= h($o['description'] ?? 'No description.') ?></span></span></a></li>
<?php endforeach ?>
  </ul>
</section>
<?php endif ?>
<?php $crumbs('foot') ?>
<?php if ($community) $GLOBALS['plugin_glyphs']['copy'] = true; // the Copy button's ?>
<?= plugin_sprite() ?>
<script>
// An icon image that doesn't load leaves its tile empty instead of showing a broken image.
for (const img of document.querySelectorAll(".tile.img img")) {
  const broken = () => img.parentElement.classList.add("broken");
  if (img.complete && !img.naturalWidth) broken(); else img.addEventListener("error", broken);
}
</script>
<?php if ($community): ?>
<script>
// A Copy button for the install line; without it the line is plain, selectable text.
(() => {
  const cli = document.querySelector(".cli"), code = cli.querySelector("code"), b = document.createElement("button");
  b.type = "button"; b.setAttribute("aria-label", "Copy the install command");
  const set = (t) => { b.innerHTML = '<svg class="glyph" aria-hidden="true"><use href="#g-copy"/></svg>'; b.append(t); };
  set("Copy");
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(code.textContent); set("Copied"); }
    catch { const r = document.createRange(); r.selectNodeContents(code); getSelection().removeAllRanges(); getSelection().addRange(r); set("Selected"); }
    setTimeout(() => set("Copy"), 1600);
  };
  cli.append(b);
})();
</script>
<?php endif ?>
<?php
page_end();
