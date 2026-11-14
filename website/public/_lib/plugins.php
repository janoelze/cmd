<?php
// The catalogue for the plugins page: cmd's own windows and the plugins included with it
// (_data/builtin.json, from registry/builtin.json), the themes that ship with cmd
// (_data/themes-builtin.json) and the community index's plugins and themes (fetched, cached,
// with a bundled fallback). Everything from the index is untrusted input: entries are rebuilt
// field by field here, so the page only ever sees plain strings, https links, Phosphor names
// and colours checked by plugin_color().
// _data/ is refreshed by scripts/website-catalog.mjs (website/deploy.sh runs it).

declare(strict_types=1);
require_once __DIR__ . '/db.php';

/** The community index cmd reads (the plugins.registry setting's default). */
const PLUGIN_INDEX_URL = 'https://raw.githubusercontent.com/janoelze/cmd/master/registry/index.json';
const PLUGIN_INDEX_TTL = 900;       // seconds a fetched copy is used
const PLUGIN_INDEX_MAX = 1 << 20;   // bytes read from the index
const PLUGIN_REPO_URL = 'https://github.com/janoelze/cmd/blob/master/';

/** What a plugin says it does (PLUGIN_PERMISSIONS in packages/protocol/src/plugins.ts; website/test/icon-parity.mjs checks it). */
const PLUGIN_PERMISSIONS = [
    'network' => 'Connects to the internet.',
    'files' => 'Reads and changes files on your Mac.',
    'shell' => 'Runs programs and commands on your Mac.',
    'terminals' => 'Reads and types into your terminals.',
    'agents' => 'Sees your agents, starts them and sends them prompts.',
    'secrets' => 'Keeps keys and tokens you give it.',
];

/** One line for the core windows whose registration carries none (the description in registry/builtin.json wins). */
const CORE_BLURBS = [
    'terminal' => 'Your shell, with agents recognised and sessions that outlive the app.',
    'browser' => 'Web pages beside your terminals, with phone, tablet and desktop sizes.',
    'inspector' => "Chrome's DevTools for a browser window, beside the page or inside it.",
    'files' => 'A folder as a tree. Open anything from it into the workspace.',
    'text' => 'Code and text with syntax colours, saved as you type.',
    'markdown' => 'Markdown, rendered.',
    'json' => 'JSON as a tree you can fold and search.',
    'pdf' => 'PDFs, in a window.',
    'sqlite' => 'Browse the tables of a SQLite database.',
    'image' => 'Images, in a window.',
    'video' => 'Videos, in a window.',
];

/** The data folder's files, read as JSON; null when missing or broken. */
function plugin_data(string $name): ?array
{
    $f = __DIR__ . '/../_data/' . $name;
    $j = is_file($f) ? json_decode((string) file_get_contents($f), true) : null;
    return is_array($j) ? $j : null;
}

/** The plain string $v, at most $max characters, or null. Control characters are dropped. */
function plugin_text(mixed $v, int $max): ?string
{
    if (!is_string($v)) return null;
    $v = trim(preg_replace('/[\x00-\x1f\x7f]+/u', ' ', $v) ?? '');
    if ($v === '' || !preg_match('//u', $v)) return null;
    return mb_strlen($v) > $max ? mb_substr($v, 0, $max - 1) . '…' : $v;
}

/** $v when it is an https URL (a host, no credentials, no spaces), else null. */
function plugin_https(mixed $v): ?string
{
    if (!is_string($v) || strlen($v) > 500 || preg_match('/[\s\x00-\x1f"\'<>\\\\]/', $v)) return null;
    $u = parse_url($v);
    if (!$u || ($u['scheme'] ?? '') !== 'https' || !preg_match('/^[a-z0-9.-]+$/i', $u['host'] ?? '') || isset($u['user']) || isset($u['pass'])) return null;
    return $v;
}

/** A list of up to $n short strings. */
function plugin_list(mixed $v, int $n = 12): array
{
    $out = [];
    foreach (is_array($v) ? array_slice($v, 0, $n) : [] as $s) {
        if ($t = plugin_text($s, 60)) $out[] = $t;
    }
    return $out;
}

/**
 * An icon as the page may draw it: ['name' => phosphor name], ['url' => https image or a bundled
 * plugin-icons/ file] or null (draw the generated one). Never markup from the index.
 */
function plugin_icon(mixed $v, bool $bundled): ?array
{
    if (!is_string($v)) return null;
    if (preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/', $v) && isset(plugin_phosphor()[$v])) return ['name' => $v];
    if ($bundled && preg_match('#^plugin-icons/[a-z0-9._-]+\.(svg|png)$#', $v) && is_file(__DIR__ . '/../_data/' . $v)) return ['url' => $v];
    if (($u = plugin_https($v)) && preg_match('/\.(svg|png)$/i', parse_url($u, PHP_URL_PATH) ?? '')) return ['url' => $u];
    return null;
}

/** Phosphor's regular icons: name → the shapes inside its 256×256 svg (_data/phosphor.json). */
function plugin_phosphor(): array
{
    static $set = null;
    return $set ??= plugin_data('phosphor.json') ?? [];
}

/** The bundled cards: core windows and included plugins. */
function plugin_builtin(): array
{
    $out = [];
    foreach (plugin_data('builtin.json')['plugins'] ?? [] as $p) {
        $id = plugin_text($p['id'] ?? null, 80);
        $title = plugin_text($p['title'] ?? null, 80);
        $kind = $p['kind'] ?? '';
        if (!$id || !$title || !in_array($kind, ['core', 'included'], true)) continue;
        $out[] = [
            'badge' => $kind === 'core' ? 'builtin' : 'included',
            'core' => $kind === 'core',
            'id' => $id,
            'title' => $title,
            'description' => plugin_text($p['description'] ?? null, 200) ?? ($kind === 'core' ? (CORE_BLURBS[$id] ?? null) : null),
            'icon' => plugin_icon($p['icon'] ?? null, true),
            'widgets' => plugin_list($p['widgets'] ?? []),
            'commands' => plugin_list($p['commands'] ?? []),
            'windows' => [], 'settings' => [],
            'author' => null, 'repo' => null, 'version' => null, 'api' => null, 'permissions' => [],
        ];
    }
    return $out;
}

/** The community index's JSON: fetched at most every PLUGIN_INDEX_TTL seconds, else the last copy, else the bundled one. */
function plugin_index_raw(): ?array
{
    $host = $_SERVER['SERVER_NAME'] ?? '';
    // Local development only: ?sample uses _data/index.sample.json (a fixture, not shipped).
    if (isset($_GET['sample']) && in_array($host, ['127.0.0.1', 'localhost'], true) && ($s = plugin_data('index.sample.json'))) return $s;
    $cache = data_dir() . '/plugins-index.json';
    if (!(is_file($cache) && filemtime($cache) > time() - PLUGIN_INDEX_TTL)) {
        $ctx = stream_context_create(['http' => ['timeout' => 3, 'header' => "User-Agent: endtime-instruments.org/cmd\r\n"]]);
        $json = @file_get_contents(PLUGIN_INDEX_URL, false, $ctx, 0, PLUGIN_INDEX_MAX);
        $ok = $json !== false && is_array($j = json_decode($json, true)) && ($j['version'] ?? 0) === 1 && is_array($j['plugins'] ?? null);
        if ($ok) {
            if (!is_dir(data_dir())) @mkdir(data_dir(), 0700, true);
            @file_put_contents($cache, $json, LOCK_EX);
        } elseif (is_file($cache)) {
            @touch($cache); // try again later, not on every request
        }
    }
    $j = is_file($cache) ? json_decode((string) @file_get_contents($cache), true) : null;
    if (is_array($j) && ($j['version'] ?? 0) === 1 && is_array($j['plugins'] ?? null)) return $j;
    return plugin_data('index.fallback.json');
}

/** Ids the index blocks. */
function plugin_blocked(array $raw): array
{
    $blocked = [];
    foreach (is_array($raw['blocked'] ?? null) ? $raw['blocked'] : [] as $b) {
        if (is_array($b) && is_string($b['id'] ?? null)) $blocked[$b['id']] = true;
    }
    return $blocked;
}

/** $id when it is a valid community id (<publisher>.<name>), else null. */
function plugin_id(mixed $id): ?string
{
    return is_string($id) && strlen($id) <= 80 && preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/', $id) ? $id : null;
}

/** "1.2.3", or null. */
function plugin_version(mixed $v): ?string
{
    return is_string($v) && preg_match('/^\d{1,5}\.\d{1,5}\.\d{1,5}$/', $v) ? $v : null;
}

/** The community cards, rebuilt from the index; entries that don't parse or are blocked are left out. */
function plugin_community(): array
{
    $raw = plugin_index_raw() ?? [];
    $blocked = plugin_blocked($raw);
    $out = [];
    foreach (array_slice(is_array($raw['plugins'] ?? null) ? $raw['plugins'] : [], 0, 500) as $p) {
        if (!is_array($p)) continue;
        $id = plugin_id($p['id'] ?? null);
        $title = plugin_text($p['title'] ?? null, 60);
        $repo = plugin_https($p['repo'] ?? null);
        $version = plugin_version($p['version'] ?? null);
        if (!$id || isset($blocked[$id]) || !$title || !$repo || !$version) continue;
        $perms = [];
        foreach (is_array($p['permissions'] ?? null) ? $p['permissions'] : [] as $k) {
            if (is_string($k) && isset(PLUGIN_PERMISSIONS[$k])) $perms[$k] = true;
        }
        $c = is_array($p['contributes'] ?? null) ? $p['contributes'] : [];
        $api = is_string($p['api'] ?? null) && preg_match('/^(?:\^|~|>=)?(\d{1,3})\.\d{1,5}\.\d{1,5}$/', $p['api'], $m) ? 'cmd API ' . $m[1] . '.x' : null;
        $out[] = [
            'badge' => 'community',
            'core' => false,
            'api' => $api,
            'id' => $id,
            'title' => $title,
            'description' => plugin_text($p['description'] ?? null, 200),
            'icon' => plugin_icon($p['icon'] ?? null, false),
            'author' => plugin_text($p['author'] ?? null, 60),
            'repo' => $repo,
            'version' => $version,
            'permissions' => array_keys($perms),
            'windows' => plugin_list($c['windows'] ?? []),
            'widgets' => [],
            'commands' => plugin_list($c['commands'] ?? []),
            'settings' => plugin_list($c['settings'] ?? []),
        ];
    }
    return $out;
}

/** Every card: community, then included, then built in; each group sorted by title. Each gets its types (plugin_types). */
function plugin_catalog(): array
{
    $cards = array_merge(plugin_community(), plugin_builtin());
    $rank = ['community' => 0, 'included' => 1, 'builtin' => 2];
    usort($cards, fn($a, $b) => $rank[$a['badge']] <=> $rank[$b['badge']] ?: strcasecmp($a['title'], $b['title']));
    foreach ($cards as &$c) $c['types'] = plugin_types($c);
    return $cards;
}

/** The types the page filters plugins by, in this order; what each covers is in plugin_types. */
const PLUGIN_TYPES = ['widgets' => 'Widgets', 'windows' => 'Windows and viewers', 'commands' => 'Commands'];

/**
 * What an entry adds, as PLUGIN_TYPES keys. A core window type without a widget is a window or
 * viewer; a built-in widget is a widget. The community index lists a plugin's windows by title
 * without saying which are widgets, and a plugin's window is added from the Library like one,
 * so those count as widgets.
 */
function plugin_types(array $c): array
{
    $t = [];
    if ($c['widgets'] || ($c['badge'] !== 'builtin' && $c['windows'])) $t[] = 'widgets';
    if ($c['badge'] === 'builtin' && !$c['widgets']) $t[] = 'windows';
    if ($c['commands']) $t[] = 'commands';
    return $t;
}

// ── themes ───────────────────────────────────────────────

/** $v when it is a #rrggbb or #rrggbbaa colour, else null. The only index values a style attribute gets. */
function plugin_color(mixed $v): ?string
{
    return is_string($v) && preg_match('/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/D', $v) ? $v : null;
}

/**
 * A theme's preview colours: background, foreground, accent and up to 8 swatches, plus, for the
 * themes that ship with cmd, chrome, dim and syntax. Null (a neutral preview) when any of them
 * isn't a colour: a half-drawn preview would misrepresent the theme.
 */
function plugin_preview(mixed $p): ?array
{
    if (!is_array($p)) return null;
    $out = [];
    foreach (['background', 'foreground', 'accent'] as $k) {
        if (!($out[$k] = plugin_color($p[$k] ?? null))) return null;
    }
    $out['colors'] = [];
    foreach (is_array($p['colors'] ?? null) ? array_slice($p['colors'], 0, 8) : [] as $c) {
        if (!($c = plugin_color($c))) return null;
        $out['colors'][] = $c;
    }
    foreach (['chrome', 'dim'] as $k) {
        if (array_key_exists($k, $p) && !($out[$k] = plugin_color($p[$k]))) return null;
    }
    if (isset($p['syntax'])) {
        if (!is_array($p['syntax'])) return null;
        foreach (['keyword', 'string', 'function', 'comment', 'number', 'type'] as $k) {
            if (!($out['syntax'][$k] = plugin_color($p['syntax'][$k] ?? null))) return null;
        }
    }
    return $out;
}

/** The themes that ship with cmd (_data/themes-builtin.json), in Settings' order. */
function plugin_themes_builtin(): array
{
    $out = [];
    foreach (plugin_data('themes-builtin.json')['themes'] ?? [] as $t) {
        $id = plugin_text($t['id'] ?? null, 80);
        $title = plugin_text($t['title'] ?? null, 80);
        $look = $t['appearance'] ?? null;
        if (!$id || !$title || !in_array($look, ['dark', 'light'], true)) continue;
        $out[] = ['badge' => 'builtin', 'id' => $id, 'title' => $title, 'appearance' => $look, 'description' => null,
            'author' => null, 'repo' => null, 'version' => null, 'preview' => plugin_preview($t['preview'] ?? null)];
    }
    return $out;
}

/** The index's themes (a missing `themes` is none), rebuilt like plugin_community(). */
function plugin_themes_community(): array
{
    $raw = plugin_index_raw() ?? [];
    $blocked = plugin_blocked($raw);
    $out = [];
    foreach (array_slice(is_array($raw['themes'] ?? null) ? $raw['themes'] : [], 0, 500) as $t) {
        if (!is_array($t)) continue;
        $id = plugin_id($t['id'] ?? null);
        $title = plugin_text($t['title'] ?? null, 60);
        $repo = plugin_https($t['repo'] ?? null);
        $version = plugin_version($t['version'] ?? null);
        $look = $t['appearance'] ?? null;
        if (!$id || isset($blocked[$id]) || !$title || !$repo || !$version || !in_array($look, ['dark', 'light'], true)) continue;
        $out[] = ['badge' => 'community', 'id' => $id, 'title' => $title, 'appearance' => $look,
            'description' => plugin_text($t['description'] ?? null, 200), 'author' => plugin_text($t['author'] ?? null, 60),
            'repo' => $repo, 'version' => $version, 'preview' => plugin_preview($t['preview'] ?? null)];
    }
    return $out;
}

/** Every theme: community first, then built in; each group by title. */
function theme_catalog(): array
{
    $all = array_merge(plugin_themes_community(), plugin_themes_builtin());
    usort($all, fn($a, $b) => ($a['badge'] === 'community' ? 0 : 1) <=> ($b['badge'] === 'community' ? 0 : 1) ?: strcasecmp($a['title'], $b['title']));
    return $all;
}

/**
 * A small cmd window in the theme's colours: a title bar, a few lines of text with the accent,
 * and the swatches as a strip. $size: wide (a card's), sm (a tile), lg (the page's header), xl (the
 * Overview's, with terminal and syntax colours). Every colour went through plugin_color().
 */
function theme_mock(array $t, string $size = 'wide'): string
{
    $p = $t['preview'];
    if (!$p) return '<span class="mock ' . $size . ' neutral" aria-hidden="true"><span class="bar"><i></i><i></i><i></i></span><span class="body"><i></i><i></i><i></i></span></span>';
    $vars = '--bg:' . $p['background'] . ';--fg:' . $p['foreground'] . ';--ac:' . $p['accent']
        . (isset($p['chrome']) ? ';--ch:' . $p['chrome'] : '') . (isset($p['dim']) ? ';--dim:' . $p['dim'] : '');
    $sw = '';
    foreach ($p['colors'] as $c) $sw .= '<i style="background:' . $c . '"></i>';
    $c = $p['colors'];
    $at = fn(int $i) => $c[$i] ?? $p['accent'];
    if ($size === 'sm') {
        return '<span class="mock sm" style="' . $vars . '" aria-hidden="true"><span class="body"><i></i><i></i><i></i></span></span>';
    }
    if ($size === 'xl') {
        $x = $p['syntax'] ?? ['keyword' => $at(4), 'string' => $at(1), 'function' => $at(3), 'comment' => $p['dim'] ?? $p['colors'][6] ?? $p['foreground'], 'number' => $at(2), 'type' => $at(5)];
        $s = fn(string $k, string $txt) => '<span style="color:' . $x[$k] . '">' . $txt . '</span>';
        $term = '<span class="ln"><span style="color:' . $p['accent'] . '">~/src/app</span> <span style="color:' . $at(1) . '">main</span> ❯ pnpm test</span>'
            . '<span class="ln"><span style="color:' . $at(1) . '">✓</span> 128 passed <span style="color:' . $at(0) . '">✗ 1 failed</span> <span style="color:' . $at(2) . '">2 skipped</span></span>'
            . '<span class="ln"><span style="color:' . $at(3) . '">info</span> watching for changes<span class="cur"></span></span>';
        $code = '<span class="ln">' . $s('comment', '// what a theme is: plain data') . '</span>'
            . '<span class="ln">' . $s('keyword', 'export const') . ' ' . $s('function', 'theme') . ': ' . $s('type', 'Theme') . ' = {</span>'
            . '<span class="ln">  id: ' . $s('string', '"' . h(mb_strtolower(preg_replace('/[^\pL\pN]+/u', '-', $t['title']))) . '"') . ', size: ' . $s('number', '14') . ',</span>'
            . '<span class="ln">};</span>';
        return '<div class="mock xl" style="' . $vars . '" role="img" aria-label="' . h($t['title']) . ' in a terminal and the editor">'
            . '<span class="bar"><i></i><i></i><i></i><b>Terminal</b><b>theme.ts</b></span>'
            . '<span class="panes"><span class="pane">' . $term . '</span><span class="pane">' . $code . '</span></span>'
            . '<span class="sw">' . $sw . '</span></div>';
    }
    return '<span class="mock ' . $size . '" style="' . $vars . '" aria-hidden="true"><span class="bar"><i></i><i></i><i></i></span>'
        . '<span class="body"><i></i><i></i><i></i><i></i></span><span class="sw">' . $sw . '</span></span>';
}

// ── icons ────────────────────────────────────────────────

/** generatedIcon(id) in packages/protocol/src/plugin-check.ts, byte for byte (website/test/icon-parity.mjs checks it). */
function generated_icon(string $id): string
{
    $h = plugin_fnv($id);
    $hue = ($h % 12) * 30;
    $bits = (($h ^ ($h >> 15)) * 0x2c1b3c6d) & 0xffffffff;
    $bits = ($bits ^ ($bits >> 13)) & 0x7fff;
    $on = substr_count(decbin($bits), '1');
    if ($on < 4 || $on > 12) $bits ^= 0x5a5a & 0x7fff;
    $cells = '';
    for ($row = 0; $row < 5; $row++) {
        for ($col = 0; $col < 3; $col++) {
            if (!(($bits >> ($row * 3 + $col)) & 1)) continue;
            foreach ($col === 2 ? [2] : [$col, 4 - $col] as $x) {
                $cells .= '<rect x="' . (12 + $x * 8) . '" y="' . (12 + $row * 8) . '" width="8" height="8"/>';
            }
        }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="hsl(' . $hue . ' 55% 46%)"/><g fill="#fff" fill-opacity="0.92">' . $cells . '</g></svg>';
}

/** FNV-1a over the id's UTF-16 code units, as generatedIcon hashes it. */
function plugin_fnv(string $id): int
{
    $h = 0x811c9dc5;
    foreach (js_units($id) as $c) $h = (($h ^ $c) * 0x01000193) & 0xffffffff; // Math.imul(h ^ c, 0x01000193) >>> 0
    return $h;
}

/**
 * The id's tile colour: generatedIcon's hue (one of 12, so the site and the app agree), at a
 * saturation and lightness per hue that keep the white glyph on it at 3.5:1 or more (3:1 at the
 * lighter top of its gradient), the contrast WCAG asks of a graphic.
 */
function plugin_hue(string $id): array
{
    static $sat = [62, 66, 78, 60, 52, 52, 58, 64, 62, 58, 56, 62];
    static $light = [62, 46, 31, 37, 40, 39, 37, 55, 66, 64, 58, 60];
    $i = plugin_fnv($id) % 12;
    return [$i * 30, $light[$i], $sat[$i]];
}

/** The UTF-16 code units of $s, as JavaScript's charCodeAt sees them. */
function js_units(string $s): array
{
    $u = unpack('v*', (string) mb_convert_encoding($s, 'UTF-16LE', 'UTF-8'));
    return $u ? array_values($u) : [];
}

/** Phosphor names drawn on this page, for plugin_sprite(). */
$GLOBALS['plugin_glyphs'] = [];

/**
 * An entry's icon tile: the white Phosphor glyph on its colour (a <use> of plugin_sprite()), its
 * image, or its generated icon. $size is a CSS class (sm, md, lg). Decorative: the title is beside it.
 */
function plugin_tile(array $card, string $size = 'md', string $extra = ''): string
{
    $icon = $card['icon'];
    $cls = 'tile ' . $size . ($extra !== '' ? ' ' . $extra : '');
    if (isset($icon['name'])) {
        $GLOBALS['plugin_glyphs'][$icon['name']] = true;
        [$hue, $l, $sat] = plugin_hue($card['id']);
        return '<span class="' . $cls . '" style="--h:' . $hue . ';--s:' . $sat . '%;--l:' . $l . '%" aria-hidden="true"><svg viewBox="0 0 256 256"><use href="#g-' . $icon['name'] . '"/></svg></span>';
    }
    if (isset($icon['url'])) {
        return '<span class="' . $cls . ' img" aria-hidden="true"><img src="' . h($icon['url']) . '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>';
    }
    return '<span class="' . $cls . ' img" aria-hidden="true"><img src="data:image/svg+xml,' . rawurlencode(generated_icon($card['id'])) . '" alt=""></span>';
}

/** The glyphs plugin_tile() used, once each, as <symbol>s; call it after the last tile. */
function plugin_sprite(): string
{
    $out = '';
    foreach (array_keys($GLOBALS['plugin_glyphs']) as $n) {
        $out .= '<symbol id="g-' . $n . '" viewBox="0 0 256 256">' . plugin_phosphor()[$n] . '</symbol>';
    }
    return '<svg class="sprite" aria-hidden="true" focusable="false">' . $out . '</svg>';
}
