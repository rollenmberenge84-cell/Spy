<?php
/** /api/products — catalogue, till lookup by barcode/SKU, admin create/update. */

function product_make_sku($name, $size) {
    $base = preg_replace('/[^A-Z0-9]+/', '', strtoupper($name));
    $base = $base === '' ? 'ITEM' : substr($base, 0, 6);
    $pack = preg_replace('/[^A-Z0-9]+/', '', strtoupper((string) $size));
    $pack = $pack === '' ? '' : '-' . substr($pack, 0, 5);
    $suffix = strtoupper(substr(base_convert((string) (int) (microtime(true) * 1000), 10, 36), -4));
    return "SUP-$base$pack-$suffix";
}

function product_schema($partial = false) {
    return [
        'name'          => ['type' => 'string', 'trim' => true, 'min' => 2, 'required' => !$partial, 'message' => 'Product name is required'],
        'brand'         => ['type' => 'string', 'trim' => true, 'nullable' => true],
        'category_id'   => ['type' => 'int', 'positive' => true, 'nullable' => true],
        'unit'          => ['type' => 'string', 'trim' => true, 'min' => 1, 'max' => 16, 'default' => 'bottle'],
        'pack_size'     => ['type' => 'string', 'trim' => true, 'max' => 40, 'nullable' => true],
        'barcode'       => ['type' => 'string', 'trim' => true, 'min' => 4, 'max' => 60, 'nullable' => true,
                            'message' => 'A barcode must be at least 4 characters'],
        'buying_price'  => ['type' => 'number', 'min' => 0, 'required' => !$partial],
        'selling_price' => ['type' => 'number', 'min' => 0, 'required' => !$partial],
        'supplier_id'   => ['type' => 'int', 'nullable' => true],
        'reorder_level' => ['type' => 'int', 'min' => 0, 'default' => 10],
        'sku'           => ['type' => 'string', 'trim' => true, 'min' => 3, 'max' => 40, 'nullable' => true],
        'is_active'     => ['type' => 'int', 'min' => 0, 'max' => 1],
    ];
}

function route_products($method, $rest, $body) {
    authenticate();

    // GET /products/lookup — the till's scan endpoint (barcode, SKU or QR payload)
    if ($method === 'GET' && ($rest[0] ?? '') === 'lookup') {
        $code = trim((string) ($_GET['code'] ?? ''));
        if ($code === '') error_out('code query parameter is required', 400);
        // Availability is always read from the till of the branch in scope.
        $locId = inv_default_sales_location_id(branch_write_id('a sale'));
        $p = one(
            'SELECT p.id, p.sku, p.barcode, p.name, p.brand, p.unit, p.pack_size, p.selling_price, p.is_active,
                c.name AS category_name,
                COALESCE((SELECT qty FROM inventory_balances b WHERE b.product_id = p.id AND b.location_id = ?), 0) AS available_qty
             FROM products p LEFT JOIN categories c ON c.id = p.category_id
             WHERE (upper(p.barcode) = upper(?) OR upper(p.sku) = upper(?) OR upper(p.qr_payload) = upper(?))',
            [$locId, $code, $code, $code]
        );
        if (!$p) error_out("No product found for code \"$code\"", 404);
        if (!$p['is_active']) error_out("{$p['name']} is deactivated and cannot be sold", 400);
        $p['id'] = (int) $p['id'];
        $p['available_qty'] = (int) $p['available_qty'];
        json_out($p);
    }

    // Collection: GET list / POST create
    if (count($rest) === 0) {
        if ($method === 'GET') {
            $search = (string) ($_GET['search'] ?? '');
            $active = (string) ($_GET['active'] ?? '');
            $cat    = (string) ($_GET['category_id'] ?? '');
            $page   = max(1, (int) ($_GET['page'] ?? 1));
            $limit  = min(200, max(1, (int) ($_GET['limit'] ?? 20)));
            $off    = ($page - 1) * $limit;
            $like   = "%$search%";
            $where  = "WHERE (? = '' OR p.name LIKE ? OR p.sku LIKE ? OR COALESCE(p.brand,'') LIKE ? OR COALESCE(p.barcode,'') LIKE ?)
                       AND (? = '' OR p.is_active = ?)
                       AND (? = '' OR p.category_id = ?)";
            $args = [$search, $like, $like, $like, $like, $active, (int) $active, $cat, (int) $cat];
            $total = (int) scalar("SELECT COUNT(*) FROM products p $where", $args);
            // Stock columns follow the branch scope; the catalogue itself is shared.
            $bal = branch_sql('b');
            $rows = all(
                "SELECT p.*, s.name AS supplier_name, c.name AS category_name,
                    COALESCE((SELECT SUM(b.qty) FROM inventory_balances b WHERE b.product_id = p.id AND $bal), 0) AS total_qty,
                    COALESCE((SELECT SUM(b.qty * b.avg_cost) FROM inventory_balances b WHERE b.product_id = p.id AND $bal), 0) AS stock_value
                 FROM products p
                 LEFT JOIN suppliers s ON s.id = p.supplier_id
                 LEFT JOIN categories c ON c.id = p.category_id
                 $where ORDER BY c.sort_order, p.name LIMIT $limit OFFSET $off", $args);
            json_out(['data' => $rows, 'total' => $total, 'page' => $page, 'pages' => (int) ceil($total / $limit)]);
        }
        if ($method === 'POST') {
            require_admin();
            $b = validate($body, product_schema(false));
            $sku = strtoupper($b['sku'] ?? product_make_sku($b['name'], $b['pack_size'] ?? ''));
            q('INSERT INTO products (sku, barcode, qr_payload, name, brand, category_id, unit, pack_size, buying_price, selling_price, supplier_id, reorder_level)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [$sku, $b['barcode'] ?? null, $sku, $b['name'], $b['brand'] ?? null, $b['category_id'] ?? null,
                 $b['unit'] ?? 'bottle', $b['pack_size'] ?? null, $b['buying_price'], $b['selling_price'],
                 $b['supplier_id'] ?? null, $b['reorder_level'] ?? 10]);
            $created = one('SELECT * FROM products WHERE id = ?', [last_id()]);
            audit('create', 'product', $created['id'], null, $created);
            json_out($created, 201);
        }
    }

    // Item: /products/{id}
    if (isset($rest[0]) && ctype_digit((string) $rest[0]) && count($rest) === 1) {
        $id = (int) $rest[0];
        if ($method === 'GET') {
            $p = one('SELECT p.*, s.name AS supplier_name, c.name AS category_name FROM products p
                      LEFT JOIN suppliers s ON s.id = p.supplier_id
                      LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?', [$id]);
            if (!$p) error_out('Product not found', 404);
            $p['stock'] = all("SELECT l.name AS location, br.name AS branch_name, b.qty, b.avg_cost
                               FROM inventory_balances b
                               JOIN locations l ON l.id = b.location_id
                               JOIN branches br ON br.id = b.branch_id
                               WHERE b.product_id = ? AND " . branch_sql('b') . "
                               ORDER BY br.name, l.name", [$id]);
            $p['recent_movements'] = all(
                "SELECT m.*, l.name AS location, br.name AS branch_name, u.full_name AS user_name FROM stock_movements m
                 JOIN locations l ON l.id = m.location_id
                 JOIN branches br ON br.id = m.branch_id
                 LEFT JOIN users u ON u.id = m.user_id
                 WHERE m.product_id = ? AND " . branch_sql('m') . "
                 ORDER BY m.created_at DESC, m.id DESC LIMIT 15", [$id]);
            json_out($p);
        }
        if ($method === 'PUT') {
            require_admin();
            $before = one('SELECT * FROM products WHERE id = ?', [$id]);
            if (!$before) error_out('Product not found', 404);
            $patch = validate($body, product_schema(true), true);
            $b = array_merge($before, $patch);
            q("UPDATE products SET name=?, brand=?, category_id=?, unit=?, pack_size=?, barcode=?,
                buying_price=?, selling_price=?, supplier_id=?, reorder_level=?, is_active=?, updated_at=NOW() WHERE id=?",
                [$b['name'], $b['brand'] ?: null, $b['category_id'] ?: null, $b['unit'] ?: 'bottle', $b['pack_size'] ?: null,
                 $b['barcode'] ?: null, $b['buying_price'], $b['selling_price'], $b['supplier_id'] ?: null, $b['reorder_level'],
                 array_key_exists('is_active', $patch) ? $patch['is_active'] : $before['is_active'], $id]);
            $after = one('SELECT * FROM products WHERE id = ?', [$id]);
            audit('update', 'product', $id, $before, $after);
            json_out($after);
        }
    }
}
