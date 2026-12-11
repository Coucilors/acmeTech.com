const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const DB_PATH = path.join(__dirname, 'data.json');

function load() {
  if (!fs.existsSync(DB_PATH)) {
    const adminId = uuidv4();
    const luisId = uuidv4();
    const acc1 = uuidv4();
    const acc2 = uuidv4();
    const data = {
      users: [
        { id: adminId, email: 'admin@kredivault.com', password: bcrypt.hashSync('admin123', 10), name: 'Admin', phone: '+1 555 000 0000', role: 'admin', status: 'active', created_at: new Date().toISOString() },
        { id: luisId, email: 'luis@kredivault.com', password: bcrypt.hashSync('password123', 10), name: 'Luis', phone: '+1 555 012 3456', role: 'user', status: 'active', created_at: new Date().toISOString() }
      ],
      accounts: [
        { id: acc1, user_id: luisId, account_number: '1043961339', type: 'Checking', balance: 644650.00, currency: 'USD', is_default: 1, status: 'active', created_at: new Date().toISOString() },
        { id: acc2, user_id: luisId, account_number: '1043961340', type: 'Savings', balance: 28500.00, currency: 'USD', is_default: 0, status: 'active', created_at: new Date().toISOString() }
      ],
      transactions: [
        { id: uuidv4(), account_id: acc1, user_id: luisId, amount: 3000, type: 'credit', description: 'Wire Transfer Received – ACME Corp', counterparty: 'ACME Corp', status: 'completed', flagged: 0, created_at: '2026-07-26T22:16:00' },
        { id: uuidv4(), account_id: acc1, user_id: luisId, amount: -450, type: 'debit', description: 'Online Purchase – Amazon', counterparty: 'Amazon', status: 'completed', flagged: 0, created_at: '2026-07-25T14:32:00' },
        { id: uuidv4(), account_id: acc1, user_id: luisId, amount: -89.99, type: 'debit', description: 'Subscription – Netflix', counterparty: 'Netflix', status: 'completed', flagged: 0, created_at: '2026-07-24T09:15:00' },
        { id: uuidv4(), account_id: acc1, user_id: luisId, amount: 5200, type: 'credit', description: 'Direct Deposit – Payroll', counterparty: 'Employer Inc', status: 'completed', flagged: 0, created_at: '2026-07-22T08:00:00' },
        { id: uuidv4(), account_id: acc1, user_id: luisId, amount: -1200, type: 'debit', description: 'Transfer to Savings', counterparty: 'Own Account', status: 'completed', flagged: 0, created_at: '2026-07-20T16:45:00' }
      ]
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
    console.log('Database seeded.');
    return data;
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function save(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

let data = load();

module.exports = {
  get() { return data; },
  save() { save(data); },
  reload() { data = load(); }
};
