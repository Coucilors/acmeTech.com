const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'kredivault-secure-key-2026';

app.use(cors({
    origin: 'https://vault.kredivault.com',
    credentials: true
}));
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

function auth(requiredRole = null) {
  return (req, res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return res.status(401).json({ error: 'Authentication required' });
    try {
      const payload = jwt.verify(header.split(' ')[1], JWT_SECRET);
      req.user = payload;
      if (requiredRole && payload.role !== requiredRole) return res.status(403).json({ error: 'Insufficient permissions' });
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

function genAcc() {
  return String(Math.floor(1000000000 + Math.random() * 9000000000));
}

// AUTH
app.post('/api/auth/signup', (req, res) => {
  const { name, email, password, phone } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const data = db.get();
  if (data.users.find(u => u.email === email.toLowerCase())) return res.status(409).json({ error: 'Email already registered' });

  const id = uuidv4();
  data.users.push({
    id, email: email.toLowerCase(), password: bcrypt.hashSync(password, 10),
    name: name.trim(), phone: phone || null, role: 'user', status: 'active', created_at: new Date().toISOString()
  });
  const accId = uuidv4();
  const accNum = genAcc();
  data.accounts.push({
    id: accId, user_id: id, account_number: accNum, type: 'Checking',
    balance: 0, currency: 'USD', is_default: 1, status: 'active', created_at: new Date().toISOString()
  });
  db.save();
  const token = jwt.sign({ id, email: email.toLowerCase(), name, role: 'user' }, JWT_SECRET, { expiresIn: '7d' });
  res.status(201).json({ token, user: { id, email: email.toLowerCase(), name, role: 'user' }, accountNumber: accNum });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const data = db.get();
  const user = data.users.find(u => u.email === email.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password)) return res.status(401).json({ error: 'Invalid email or password' });
  if (user.status !== 'active') return res.status(403).json({ error: 'Account is suspended. Contact support.' });
  const token = jwt.sign({ id: user.id, email: user.email, name: user.name, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role, phone: user.phone } });
});

app.get('/api/auth/me', auth(), (req, res) => {
  const user = db.get().users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const { password, ...safe } = user;
  res.json(safe);
});

// ACCOUNTS
app.get('/api/accounts', auth(), (req, res) => {
  res.json(db.get().accounts.filter(a => a.user_id === req.user.id).sort((a,b) => b.is_default - a.is_default));
});

app.get('/api/accounts/default', auth(), (req, res) => {
  const accounts = db.get().accounts.filter(a => a.user_id === req.user.id);
  res.json(accounts.find(a => a.is_default) || accounts[0] || null);
});

// TRANSACTIONS
app.get('/api/transactions', auth(), (req, res) => {
  const txs = db.get().transactions.filter(t => t.user_id === req.user.id)
    .sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
  res.json(txs);
});

app.post('/api/transfer', auth(), (req, res) => {
  const { fromAccountId, amount, recipientName, memo } = req.body;
  const amt = parseFloat(amount);
  if (!fromAccountId || !amt || amt <= 0 || !recipientName) return res.status(400).json({ error: 'Invalid transfer data' });
  const data = db.get();
  const account = data.accounts.find(a => a.id === fromAccountId && a.user_id === req.user.id);
  if (!account) return res.status(404).json({ error: 'Account not found' });
  if (account.balance < amt) return res.status(400).json({ error: 'Insufficient funds' });

  account.balance = Math.round((account.balance - amt) * 100) / 100;
  const txId = uuidv4();
  data.transactions.unshift({
    id: txId, account_id: fromAccountId, user_id: req.user.id, amount: -amt, type: 'debit',
    description: memo || 'Outgoing transfer', counterparty: recipientName, status: 'completed',
    flagged: 0, created_by: req.user.id, created_at: new Date().toISOString()
  });
  db.save();
  res.json({ success: true, newBalance: account.balance, transactionId: txId });
});

// ADMIN
app.get('/api/admin/users', auth('admin'), (req, res) => {
  const data = db.get();
  const users = data.users.map(u => {
    const acc = data.accounts.find(a => a.user_id === u.id && a.is_default) || data.accounts.find(a => a.user_id === u.id);
    return {
      id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role, status: u.status, created_at: u.created_at,
      balance: acc ? acc.balance : 0, account_number: acc ? acc.account_number : null
    };
  });
  res.json(users);
});

app.post('/api/admin/users', auth('admin'), (req, res) => {
  const { name, email, password, role, status, phone } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Missing fields' });
  const data = db.get();
  if (data.users.find(u => u.email === email.toLowerCase())) return res.status(409).json({ error: 'Email already exists' });
  const id = uuidv4();
  data.users.push({
    id, email: email.toLowerCase(), password: bcrypt.hashSync(password, 10),
    name, phone: phone || null, role: role || 'user', status: status || 'active', created_at: new Date().toISOString()
  });
  const accId = uuidv4();
  const accNum = genAcc();
  data.accounts.push({ id: accId, user_id: id, account_number: accNum, type: 'Checking', balance: 0, currency: 'USD', is_default: 1, status: 'active', created_at: new Date().toISOString() });
  db.save();
  res.status(201).json({ id, email, name, role: role || 'user', accountNumber: accNum });
});

app.patch('/api/admin/users/:id', auth('admin'), (req, res) => {
  const data = db.get();
  const user = data.users.find(u => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (req.body.name) user.name = req.body.name;
  if (req.body.role) user.role = req.body.role;
  if (req.body.status) user.status = req.body.status;
  if (req.body.phone !== undefined) user.phone = req.body.phone;
  db.save();
  res.json({ success: true });
});

app.post('/api/admin/fund', auth('admin'), (req, res) => {
  const { accountId, amount, type, description } = req.body;
  const amt = parseFloat(amount);
  if (!accountId || !amt || amt <= 0 || !['credit', 'debit'].includes(type)) {
    return res.status(400).json({ error: 'Invalid funding data' });
  }
  const data = db.get();
  const account = data.accounts.find(a => a.id === accountId);
  if (!account) return res.status(404).json({ error: 'Account not found' });

  if (type === 'credit') account.balance = Math.round((account.balance + amt) * 100) / 100;
  else {
    if (account.balance < amt) return res.status(400).json({ error: 'Insufficient funds for debit' });
    account.balance = Math.round((account.balance - amt) * 100) / 100;
  }

  const txId = uuidv4();
  data.transactions.unshift({
    id: txId, account_id: accountId, user_id: account.user_id,
    amount: type === 'credit' ? amt : -amt, type,
    description: description || (type === 'credit' ? 'Account funding' : 'Account adjustment'),
    counterparty: 'System / Admin', status: 'completed', flagged: 0,
    created_by: req.user.id, created_at: new Date().toISOString()
  });
  db.save();
  res.json({ success: true, newBalance: account.balance, transactionId: txId, message: `${type === 'credit' ? 'Credited' : 'Debited'} ${amt.toFixed(2)} successfully` });
});

app.get('/api/admin/transactions', auth('admin'), (req, res) => {
  const data = db.get();
  const txs = data.transactions.map(t => {
    const user = data.users.find(u => u.id === t.user_id) || {};
    const acc = data.accounts.find(a => a.id === t.account_id) || {};
    return { ...t, user_name: user.name, user_email: user.email, account_number: acc.account_number };
  }).sort((a,b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 200);
  res.json(txs);
});

app.patch('/api/admin/transactions/:id/flag', auth('admin'), (req, res) => {
  const data = db.get();
  const tx = data.transactions.find(t => t.id === req.params.id);
  if (tx) { tx.flagged = req.body.flagged ? 1 : 0; db.save(); }
  res.json({ success: true });
});

app.get('/api/admin/stats', auth('admin'), (req, res) => {
  const data = db.get();
  res.json({
    users: data.users.length,
    accounts: data.accounts.filter(a => a.status === 'active').length,
    transactions: data.transactions.length,
    flagged: data.transactions.filter(t => t.flagged).length,
    totalBalance: data.accounts.reduce((s, a) => s + a.balance, 0)
  });
});

app.get('/api/admin/accounts', auth('admin'), (req, res) => {
  const data = db.get();
  res.json(data.accounts.map(a => {
    const u = data.users.find(x => x.id === a.user_id) || {};
    return { ...a, user_name: u.name, user_email: u.email };
  }).sort((a,b) => b.balance - a.balance));
});

app.get('*', (req, res) => {
  if (!req.path.startsWith('/api')) res.sendFile(path.join(__dirname, '../frontend/index.html'));
  else res.status(404).json({ error: 'Not found' });
});

app.listen(PORT, () => {
  console.log(`Kredivault running at http://localhost:${PORT}`);
  console.log('Admin: admin@kredivault.com / admin123');
  console.log('User:  luis@kredivault.com / password123');
});
