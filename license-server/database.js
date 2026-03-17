const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'data', 'license.db');
const dataDir = path.dirname(dbPath);

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let db;

async function initDatabase() {
  const SQL = await initSqlJs();
  
  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT UNIQUE NOT NULL,
      machine_code TEXT NOT NULL,
      status TEXT DEFAULT 'PENDING',
      total_amount REAL DEFAULT 0,
      trade_no TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      paid_at DATETIME
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS licenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_code TEXT UNIQUE NOT NULL,
      license_key TEXT NOT NULL,
      order_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  saveDatabase();
  
  console.log('数据库初始化完成:', dbPath);
  return db;
}

function saveDatabase() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);
  }
}

const orderDb = {
  create(orderId, machineCode, totalAmount) {
    const stmt = db.prepare(`
      INSERT INTO orders (order_id, machine_code, total_amount, status)
      VALUES (?, ?, ?, 'PENDING')
    `);
    stmt.run([orderId, machineCode, totalAmount]);
    stmt.free();
    saveDatabase();
    return { orderId, machineCode, totalAmount };
  },

  updateStatus(orderId, status, tradeNo = null) {
    const stmt = db.prepare(`
      UPDATE orders SET status = ?, trade_no = ?, paid_at = datetime('now')
      WHERE order_id = ?
    `);
    stmt.run([status, tradeNo, orderId]);
    stmt.free();
    saveDatabase();
    return { orderId, status, tradeNo };
  },

  findByOrderId(orderId) {
    const stmt = db.prepare('SELECT * FROM orders WHERE order_id = ?');
    stmt.bind([orderId]);
    let result = null;
    if (stmt.step()) {
      const row = stmt.getAsObject();
      result = row;
    }
    stmt.free();
    return result;
  },

  findByMachineCode(machineCode) {
    const stmt = db.prepare('SELECT * FROM orders WHERE machine_code = ? ORDER BY created_at DESC');
    stmt.bind([machineCode]);
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  },

  findAll() {
    const stmt = db.prepare('SELECT * FROM orders ORDER BY created_at DESC');
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  }
};

const licenseDb = {
  create(machineCode, licenseKey, orderId) {
    db.run(`
      INSERT OR REPLACE INTO licenses (machine_code, license_key, order_id, created_at)
      VALUES (?, ?, ?, datetime('now'))
    `, [machineCode, licenseKey, orderId]);
    saveDatabase();
    return { machineCode, licenseKey, orderId };
  },

  findByMachineCode(machineCode) {
    const stmt = db.prepare('SELECT * FROM licenses WHERE machine_code = ?');
    stmt.bind([machineCode]);
    let result = null;
    if (stmt.step()) {
      result = stmt.getAsObject();
    }
    stmt.free();
    return result;
  },

  findAll() {
    const stmt = db.prepare('SELECT * FROM licenses ORDER BY created_at DESC');
    const results = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return results;
  }
};

module.exports = {
  initDatabase,
  saveDatabase,
  orderDb,
  licenseDb,
  getDb: () => db
};
