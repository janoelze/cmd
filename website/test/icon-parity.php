<?php
// Prints generated_icon() for each id given, and the permission vocabulary, as JSON
// (website/test/icon-parity.mjs diffs it against the TypeScript originals).
declare(strict_types=1);
require __DIR__ . '/../public/_lib/plugins.php';
echo json_encode(['icons' => array_map('generated_icon', array_slice($argv, 1)), 'permissions' => PLUGIN_PERMISSIONS], JSON_UNESCAPED_SLASHES);
