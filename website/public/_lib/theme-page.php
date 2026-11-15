<?php
// One theme's page (plugins/?kind=themes&id=<id>), included by plugins/index.php with $entry (null:
// no such id), $all (the themes) and $css: its preview, title and description, how to add it, a
// larger preview with its terminal and syntax colours, its palette, details, related themes and a
// breadcrumb. Like the plugin page (_lib/plugin-page.php), minus permissions: a theme runs nothing.

declare(strict_types=1);

if ($entry === null) {
    http_response_code(404);
    page_start('cmd themes', 'Plugins and themes for cmd.', 'plugins/', true, $css);
    ?>
<section class="missing">
  <h1>No theme with that id</h1>
  <p>It may have been renamed or taken out of the index.</p>
  <p><a class="button secondary small" href="./?kind=themes">All themes</a></p>
</section>
<?php
    page_end();
    return;
}

$t = $entry;
$community = $t['badge'] === 'community';
$look = LOOKS[$t['appearance']];
$lookUrl = './?kind=themes&look=' . $t['appearance'] . '#catalogue';

$crumbs = function (string $where) use ($t, $look, $lookUrl): void {
    ?>
<nav class="crumbs <?= $where ?>" aria-label="Breadcrumb"><ol>
  <li><a href="./?kind=themes#catalogue">Themes</a></li>
  <li><a href="<?= h($lookUrl) ?>"><?= h($look) ?> themes</a></li>
  <li aria-current="page"><?= h($t['title']) ?></li>
</ol></nav>
<?php
};

/** Up to 9 others: the same appearance first, then the same source; then by title. */
$related = [];
foreach ($all as $o) {
    if ($o['id'] === $t['id']) continue;
    $related[] = [($o['appearance'] === $t['appearance'] ? 2 : 0) + ($o['badge'] === $t['badge'] ? 1 : 0), $o];
}
usort($related, fn($a, $b) => $b[0] <=> $a[0] ?: strcasecmp($a[1]['title'], $b[1]['title']));
$related = array_slice(array_column($related, 1), 0, 9);

/** The palette, named: [label, colour]. */
$palette = [];
if ($p = $t['preview']) {
    $palette = [['Background', $p['background']], ['Text', $p['foreground']], ['Accent', $p['accent']]];
    foreach ($p['colors'] as $i => $c) $palette[] = [['Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'Bright black', 'White'][$i] ?? 'Colour ' . ($i + 1), $c];
    // Community themes name their swatches freely; only cmd's own follow the terminal's order.
    if ($community) foreach ($palette as $i => &$row) if ($i > 2) $row[0] = 'Colour ' . ($i - 2);
    unset($row);
}
$repoLabel = $t['repo'] ? preg_replace('#^https://(www\.)?(github\.com/)?#', '', $t['repo']) : null;
$install = 'cmd theme install ' . $t['id'];

page_start($t['title'] . ' · cmd themes', $t['description'] ?? ($t['title'] . ', a ' . strtolower($look) . ' theme for cmd.'), 'plugins/', true, $css, 'plugins/?kind=themes&id=' . rawurlencode($t['id']));
$crumbs('top');
?>
<div class="d-head theme">
  <?= theme_mock($t, 'lg') ?>
  <div>
    <h1><?= h($t['title']) ?></h1>
    <p class="by"><?php if ($community && $t['author']): ?><span>by <?= h($t['author']) ?></span><?php endif ?><?= badge($t) ?><span class="badge" data-tone="neutral"><?= h($look) ?></span></p>
  </div>
</div>
<p class="d-lede"><?= h($t['description'] ?? ('A ' . strtolower($look) . ' theme that ships with cmd.')) ?></p>
<div class="d-actions">
<?php if ($community): ?>
  <a class="button" href="cmd://theme/<?= h(rawurlencode($t['id'])) ?>">Add to cmd</a>
  <div class="cli"><code><?= h($install) ?></code></div>
<?php else: ?>
  <span class="ships"><?= glyph('check-circle') ?>Ships with cmd</span>
  <span>Pick it in Settings → Appearance.</span>
<?php endif ?>
</div>

<div class="d-cols">
  <section class="d-main" aria-labelledby="overview">
    <h2 id="overview">Overview</h2>
<?php if ($t['preview']): ?>
    <?= theme_mock($t, 'xl') ?>
<?php else: ?>
    <p>This theme's preview colours aren't valid, so there is nothing to show here.</p>
<?php endif ?>
    <h3>What it changes</h3>
    <p>The colours of the app, its terminals and its editor. A theme is a file of colours: it runs nothing and needs no permissions.</p>
<?php if ($palette): ?>
    <h3>Palette</h3>
    <ul class="palette">
<?php foreach ($palette as [$label, $c]): ?>
      <li><i style="background:<?= $c ?>"></i><span><?= h($label) ?><code><?= h(strtolower($c)) ?></code></span></li>
<?php endforeach ?>
    </ul>
<?php endif ?>
  </section>

  <aside class="d-side">
    <section aria-labelledby="about">
      <h2 id="about">About</h2>
<?php if ($community): ?>
      <p>A community theme, reviewed before it was listed.</p>
<?php endif ?>
      <ul class="chips" aria-label="Appearance">
        <li><a href="<?= h($lookUrl) ?>"><?= glyph($t['appearance'] === 'dark' ? 'moon' : 'sun') ?><?= h($look) ?></a></li>
      </ul>
    </section>
    <section aria-labelledby="details">
      <h2 id="details">Details</h2>
      <dl class="facts">
<?php if ($t['version']): ?>
        <dt>Version</dt><dd><?= h($t['version']) ?></dd>
<?php endif ?>
<?php if ($t['author']): ?>
        <dt>Author</dt><dd><?= h($t['author']) ?></dd>
<?php endif ?>
<?php if ($t['repo']): ?>
        <dt>Repository</dt><dd><a href="<?= h($t['repo']) ?>" rel="noopener"><?= h($repoLabel) ?></a></dd>
<?php endif ?>
        <dt>Appearance</dt><dd><?= h($look) ?></dd>
        <dt>Source</dt><dd><a href="<?= h('./?kind=themes&show=' . $t['badge'] . '#catalogue') ?>"><?= h(SOURCES[$t['badge']][0]) ?></a></dd>
        <dt>ID</dt><dd><code><?= h($t['id']) ?></code></dd>
      </dl>
    </section>
  </aside>
</div>

<?php if ($related): ?>
<section class="related" aria-labelledby="related">
  <h2 id="related">Related</h2>
  <ul class="rel">
<?php foreach ($related as $o): ?>
    <li><a href="<?= h(entry_url($o)) ?>"><?= theme_mock($o, 'sm') ?><span><b><?= h($o['title']) ?></b><span><?= h(LOOKS[$o['appearance']] . ' · ' . ($o['badge'] === 'community' ? ($o['author'] ? 'by ' . $o['author'] : 'Community') : 'Included')) ?></span></span></a></li>
<?php endforeach ?>
  </ul>
</section>
<?php endif ?>
<?php $crumbs('foot') ?>
<?php if ($community) $GLOBALS['plugin_glyphs']['copy'] = true; // the Copy button's ?>
<?= plugin_sprite() ?>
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
