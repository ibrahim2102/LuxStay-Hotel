const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const crypto = require('crypto');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3007;
const HOST = process.env.HOST || 'http://localhost';
const BASE_URL = process.env.BASE_URL || `${HOST}:${PORT}`;

const PAY_TO_NUMBER = process.env.PAY_TO_NUMBER || '01778715126';

// Simple Payment Configuration
const PAYMENT_CONFIG = {
    success_url: `${BASE_URL}/payment/success`,
    fail_url: `${BASE_URL}/payment/fail`,
    cancel_url: `${BASE_URL}/payment/cancel`
};

console.log('Payment Configuration initialized with:', PAYMENT_CONFIG);

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
// serve static assets (frontend) from project root
// previous public directory may not exist; using parent folder so index.html and assets are reachable
app.use(express.static(path.join(__dirname, '..')))
// Database setup
const db = new sqlite3.Database('./hotel.db', (err) => {
    if (err) {
        console.error('Error opening database:', err);
    } else {
        console.log('Connected to SQLite database');
        initializeDatabase();
    }
});

// Initialize database tables
function initializeDatabase() {
    const tables = [
        // Users table
        `CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT DEFAULT 'user',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`,
        
        // Rooms table
        `CREATE TABLE IF NOT EXISTS rooms (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            number TEXT UNIQUE NOT NULL,
            type TEXT NOT NULL,
            price REAL NOT NULL,
            capacity INTEGER NOT NULL,
            status TEXT DEFAULT 'available',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`,
        
        // Bookings table
        `CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            room_id INTEGER,
            check_in_date TEXT NOT NULL,
            check_out_date TEXT NOT NULL,
            guests INTEGER NOT NULL,
            total_amount REAL NOT NULL,
            status TEXT DEFAULT 'pending',
            payment_status TEXT DEFAULT 'pending',
            tran_id TEXT,
            payment_details TEXT,
            special_requests TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id),
            FOREIGN KEY (room_id) REFERENCES rooms (id)
        )`,
        
        // Settings table
        `CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hotel_name TEXT DEFAULT 'LuxStay Hotel',
            contact_email TEXT DEFAULT 'info@luxstayhotel.com',
            contact_phone TEXT DEFAULT '+1 234 567 890',
            address TEXT DEFAULT '123 Hotel Street, City, Country',
            check_in_time TEXT DEFAULT '14:00',
            check_out_time TEXT DEFAULT '12:00',
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`,

        // Payments table
        `CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            booking_id INTEGER,
            tran_id TEXT,
            amount REAL,
            method TEXT,
            payer_mobile TEXT,
            status TEXT DEFAULT 'pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (booking_id) REFERENCES bookings (id)
        )`,

        // Notifications table
        `CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            title TEXT,
            message TEXT,
            is_read INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )`,

        // Contact messages table
`CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`

    ];
    
    // Check if required columns exist in bookings table and add them if they don't
    db.get("PRAGMA table_info(bookings)", (err, rows) => {
        if (err) {
            console.error('Error checking bookings table structure:', err);
            return;
        }
        
        // Add payment-related columns if they don't exist
        const addColumns = [
            "ALTER TABLE bookings ADD COLUMN payment_status TEXT DEFAULT 'pending'",
            "ALTER TABLE bookings ADD COLUMN tran_id TEXT",
            "ALTER TABLE bookings ADD COLUMN payment_details TEXT"
        ];
        
        addColumns.forEach(sql => {
            db.run(sql, (err) => {
                if (err && !err.message.includes('duplicate column name')) {
                    console.error('Error adding column:', err);
                }
            });
        });
    });
    
    tables.forEach(table => {
        db.run(table, (err) => {
                    if (err) {
                console.error('Error creating table:', err);
            }
        });
    });

    // Insert sample data if tables are empty
    insertSampleData();
}

// Insert sample data
function insertSampleData() {
    // Insert sample rooms
    const rooms = [
        { number: '101', type: 'standard', price: 99, capacity: 2 },
        { number: '102', type: 'standard', price: 99, capacity: 2 },
        { number: '201', type: 'deluxe', price: 149, capacity: 3 },
        { number: '202', type: 'deluxe', price: 149, capacity: 3 },
        { number: '301', type: 'suite', price: 249, capacity: 4 },
        { number: '302', type: 'suite', price: 249, capacity: 4 }
    ];
    
    rooms.forEach(room => {
        db.run('INSERT OR IGNORE INTO rooms (number, type, price, capacity) VALUES (?, ?, ?, ?)', 
            [room.number, room.type, room.price, room.capacity]);
    });
    
    // Insert admin user
    const adminPassword = bcrypt.hashSync('admin123', 10);
    db.run('INSERT OR IGNORE INTO users (name, email, password, role) VALUES (?, ?, ?, ?)', 
        ['Admin User', 'admin@luxstay.com', adminPassword, 'admin']);
    
    // Insert sample user
    const userPassword = bcrypt.hashSync('user123', 10);
    db.run('INSERT OR IGNORE INTO users (name, email, password, role) VALUES (?, ?, ?, ?)', 
        ['Test User', 'user@luxstay.com', userPassword, 'user']);
}

// Authentication Routes
app.post('/api/auth/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;
        
        // Check if user already exists
        db.get('SELECT id FROM users WHERE email = ?', [email], async (err, row) => {
            if (err) {
                return res.status(500).json({ error: 'Database error' });
            }
            
            if (row) {
                return res.status(400).json({ error: 'User already exists' });
            }
            
            // Hash password
            const hashedPassword = await bcrypt.hash(password, 10);
            
            // Insert new user
            db.run('INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
                [name, email, hashedPassword],
                function(err) {
                    if (err) {
                        return res.status(500).json({ error: 'Error creating user' });
                    }
                    
                    res.json({
                        message: 'User registered successfully',
                        user: {
                            id: this.lastID,
                            name,
                            email,
                            role: 'user'
                        }
                    });
                }
            );
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    
    db.get('SELECT * FROM users WHERE email = ?', [email], async (err, user) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        
        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        
        const isValidPassword = await bcrypt.compare(password, user.password);
        
        if (!isValidPassword) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        
        res.json({
            message: 'Login successful',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });
    });
});

// Users Routes
app.get('/api/users', (req, res) => {
    db.all('SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC', (err, users) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(users);
    });
});

app.post('/api/users', (req, res) => {
    const { name, email, role } = req.body;
    
    db.run('INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
        [name, email, 'defaultpassword', role],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Error creating user' });
            }
            res.json({ message: 'User created successfully', id: this.lastID });
        }
    );
});

app.delete('/api/users/:id', (req, res) => {
    const { id } = req.params;
    
    db.run('DELETE FROM users WHERE id = ?', [id], function(err) {
        if (err) {
            return res.status(500).json({ error: 'Error deleting user' });
        }
        res.json({ message: 'User deleted successfully' });
    });
});

// Rooms Routes
app.get('/api/rooms', (req, res) => {
    db.all('SELECT * FROM rooms ORDER BY number', (err, rooms) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(rooms);
    });
});

app.post('/api/rooms', (req, res) => {
    const { number, type, price, capacity } = req.body;
    
    db.run('INSERT INTO rooms (number, type, price, capacity) VALUES (?, ?, ?, ?)',
        [number, type, price, capacity],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Error creating room' });
            }
            res.json({ message: 'Room created successfully', id: this.lastID });
        }
    );
});

app.delete('/api/rooms/:id', (req, res) => {
    const { id } = req.params;
    
    db.run('DELETE FROM rooms WHERE id = ?', [id], function(err) {
        if (err) {
            return res.status(500).json({ error: 'Error deleting room' });
        }
        res.json({ message: 'Room deleted successfully' });
    });
});

// Bookings Routes
app.get('/api/bookings', (req, res) => {
    const query = `
        SELECT b.*, u.name as guest_name, r.number as room_number, r.type as room_type
        FROM bookings b
        LEFT JOIN users u ON b.user_id = u.id
        LEFT JOIN rooms r ON b.room_id = r.id
        ORDER BY b.created_at DESC
    `;
    
    db.all(query, (err, bookings) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(bookings);
    });
});

app.post('/api/bookings', (req, res) => {
    const { user_id, room_id, check_in_date, check_out_date, guests, total_amount, special_requests } = req.body;
    
    db.run(`INSERT INTO bookings (user_id, room_id, check_in_date, check_out_date, guests, total_amount, special_requests)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [user_id, room_id, check_in_date, check_out_date, guests, total_amount, special_requests],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Error creating booking' });
            }
            res.json({ message: 'Booking created successfully', id: this.lastID });
        }
    );
});

app.delete('/api/bookings/:id', (req, res) => {
    const { id } = req.params;
    
    db.run('DELETE FROM bookings WHERE id = ?', [id], function(err) {
        if (err) {
            return res.status(500).json({ error: 'Error deleting booking' });
        }
        res.json({ message: 'Booking deleted successfully' });
    });
});

// Settings Routes
app.get('/api/settings', (req, res) => {
    db.get('SELECT * FROM settings WHERE id = 1', (err, settings) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(settings);
    });
});

app.put('/api/settings', (req, res) => {
    const { hotel_name, contact_email, contact_phone, address, check_in_time, check_out_time } = req.body;
    
    db.run(`UPDATE settings SET 
            hotel_name = ?, contact_email = ?, contact_phone = ?, 
            address = ?, check_in_time = ?, check_out_time = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = 1`,
        [hotel_name, contact_email, contact_phone, address, check_in_time, check_out_time],
        function(err) {
            if (err) {
                return res.status(500).json({ error: 'Error updating settings' });
            }
            res.json({ message: 'Settings updated successfully' });
        }
    );
});

// Dashboard Stats
app.get('/api/dashboard/stats', (req, res) => {
    const stats = {};
    
    // Get total bookings
    db.get('SELECT COUNT(*) as count FROM bookings', (err, result) => {
        if (err) return res.status(500).json({ error: 'Database error' });
        stats.totalBookings = result.count;
        
        // Get available rooms
        db.get('SELECT COUNT(*) as count FROM rooms WHERE status = "available"', (err, result) => {
            if (err) return res.status(500).json({ error: 'Database error' });
            stats.availableRooms = result.count;
            
            // Get registered users
            db.get('SELECT COUNT(*) as count FROM users', (err, result) => {
                if (err) return res.status(500).json({ error: 'Database error' });
                stats.registeredUsers = result.count;
                
                // Get total revenue
                db.get('SELECT SUM(total_amount) as total FROM bookings WHERE status = "confirmed"', (err, result) => {
                    if (err) return res.status(500).json({ error: 'Database error' });
                    stats.totalRevenue = result.total || 0;
                    
                    res.json(stats);
                });
            });
        });
    });
});

// Test route
app.get('/api/test', (req, res) => {
    res.json({ message: 'API is working!' });
});

// Simple Payment Routes
app.post('/api/payment/init', (req, res) => {
    try {
        console.log('Payment initialization request received:', req.body);
        const { booking_id, amount, customer_name, customer_email, customer_phone } = req.body;
        
        // Validate required fields
        const missingFields = [];
        if (!booking_id) missingFields.push('booking_id');
        if (!amount) missingFields.push('amount');
        if (!customer_name) missingFields.push('customer_name');
        if (!customer_email) missingFields.push('customer_email');
        if (!customer_phone) missingFields.push('customer_phone');
        
        if (missingFields.length > 0) {
            console.error('Missing required payment fields:', missingFields);
            return res.status(400).json({ 
                success: false, 
                error: 'Missing required payment fields',
                missing_fields: missingFields 
            });
        }
        
        // Check if booking exists
        db.get('SELECT * FROM bookings WHERE id = ?', [booking_id], (err, booking) => {
            if (err) {
                console.error('Database error when checking booking:', err);
                return res.status(500).json({ 
                    success: false, 
                    error: 'Database error when checking booking: ' + err.message 
                });
            }
            
            if (!booking) {
                console.error('Booking not found:', booking_id);
                return res.status(404).json({ 
                    success: false, 
                    error: 'Booking not found with ID: ' + booking_id 
                });
            }
            
            const tran_id = `PAY_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            const formattedAmount = parseFloat(amount).toFixed(2);
            
            console.log('Creating payment with transaction ID:', tran_id);
            console.log('Amount:', formattedAmount);
            
            // Store booking info in database
            db.run(`UPDATE bookings SET tran_id = ?, payment_status = 'pending' WHERE id = ?`, 
                [tran_id, booking_id], function(err) {
                    if (err) {
                        console.error('Database error when updating booking:', err);
                        return res.status(500).json({ 
                            success: false, 
                            error: 'Database error when updating booking' 
                        });
                    }
                    
                    // Create payment data
                    const payment_data = {
                        tran_id: tran_id,
                        amount: formattedAmount,
                        customer_name: customer_name,
                        customer_email: customer_email,
                        customer_phone: customer_phone,
                        booking_id: booking_id
                    };
                    
                    const gateway_url = `${BASE_URL}/payment/gateway?tran_id=${tran_id}&booking_id=${booking_id}&amount=${formattedAmount}&customer_name=${encodeURIComponent(customer_name)}&customer_email=${encodeURIComponent(customer_email)}`;
                    
                    console.log('Payment initialization successful, redirecting to gateway:', gateway_url);
                    
                    const response = {
                        success: true,
                        payment_data: payment_data,
                        gateway_url: gateway_url
                    };
                    
                    console.log('Full response being sent to client:', response);
                    res.json(response);
                });
            });

    } catch (error) {
        console.error('Payment initialization error:', error);
        res.status(500).json({ 
            success: false, 
            error: 'Payment initialization failed: ' + error.message 
        });
    }
});

// Manual Mobile Payment Page
app.get('/payment/gateway', (req, res) => {
    const { tran_id, booking_id, amount, customer_name, customer_email } = req.query;

    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Manual Payment - LuxStay Hotel</title>
            <style>
                * { margin: 0; padding: 0; box-sizing: border-box; }
                body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); min-height: 100vh; display: flex; align-items: center; justify-content: center; }
                .payment-container { background: #fff; border-radius: 15px; box-shadow: 0 20px 40px rgba(0,0,0,0.1); padding: 32px; width: 92%; max-width: 560px; }
                .header { text-align: center; margin-bottom: 20px; }
                .payment-info { background: #f8f9fa; padding: 16px; border-radius: 10px; margin: 18px 0; }
                .row { display:flex; justify-content:space-between; margin:8px 0; }
                .amount { color:#28a745; font-weight:700; }
                .note { background:#fff8e1; border:1px solid #ffe8a1; padding:10px; border-radius:8px; margin-top:10px; font-size:14px; }
                label { display:block; font-weight:600; margin:10px 0 6px; }
                input, select { width:100%; padding:12px; border:2px solid #e9ecef; border-radius:8px; font-size:16px; }
                .btn { width:100%; padding:14px; border:none; border-radius:8px; font-size:16px; font-weight:600; cursor:pointer; margin-top:12px; }
                .btn-primary { background:#28a745; color:#fff; }
                .btn-secondary { background:#6c757d; color:#fff; }
                .small { font-size:12px; color:#666; margin-top:6px; }
                .success { text-align:center; padding:20px; }
            </style>
        </head>
        <body>
            <div class="payment-container">
                <div class="header">
                    <h1>Manual Mobile Payment</h1>
                    <p>LuxStay Hotel</p>
                </div>

                <div class="payment-info">
                    <div class="row"><span>Transaction ID:</span><strong>${tran_id}</strong></div>
                    <div class="row"><span>Booking ID:</span><strong>${booking_id || ''}</strong></div>
                    <div class="row"><span>Customer:</span><span>${customer_name}</span></div>
                    <div class="row"><span>Email:</span><span>${customer_email}</span></div>
                    <div class="row"><span>Total Amount:</span><span class="amount">৳${amount}</span></div>
                </div>

                <div class="payment-info">
                    <div class="row"><span>Pay To (Merchant No.):</span><strong>${PAY_TO_NUMBER}</strong></div>
                    <div class="note">Send exactly ৳${amount} to the above number using your mobile banking app. After payment, enter your mobile number and the transaction ID you received and submit.</div>
                </div>

                <div id="formSection">
                    <label for="method">Payment Method</label>
                    <select id="method">
                        <option value="bkash">bKash</option>
                        <option value="nagad">Nagad</option>
                        <option value="rocket">Rocket</option>
                        <option value="upay">Upay</option>
                    </select>

                    <label for="payerMobile">Your Mobile Number</label>
                    <input id="payerMobile" type="text" placeholder="01XXXXXXXXX" maxlength="11" />

                    <label for="payerTxn">Your Transaction ID</label>
                    <input id="payerTxn" type="text" placeholder="e.g., TXN123ABC" />

                    <button class="btn btn-primary" id="submitBtn">I Have Paid — Submit For Review</button>
                    <button class="btn btn-secondary" onclick="window.location.href='/'">Cancel</button>
                    <div class="small">Submitting creates a pending payment for admin review.</div>
                </div>

                <div id="doneSection" class="success" style="display:none">
                    <div style="font-size:64px;margin-bottom:10px">🕒</div>
                    <h2>Payment Submitted For Review</h2>
                    <p>We will verify and confirm shortly. You can close this window.</p>
                    <button class="btn btn-secondary" onclick="window.close()">Close Window</button>
                </div>
            </div>

            <script>
                document.getElementById('payerMobile').addEventListener('input', function(e){
                    e.target.value = e.target.value.replace(/[^0-9]/g,'').slice(0,11);
                });

                document.getElementById('submitBtn').addEventListener('click', async function(){
                    const payer_mobile = document.getElementById('payerMobile').value.trim();
                    const payer_txn = document.getElementById('payerTxn').value.trim();
                    const method = document.getElementById('method').value;

                    if (!payer_mobile || payer_mobile.length !== 11) { alert('Enter a valid 11-digit mobile number'); return; }
                    if (!payer_txn) { alert('Enter your transaction ID'); return; }

                    try {
                        const resp = await fetch('/api/manual-payments', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                booking_id: '${booking_id || ''}',
                                tran_id: '${tran_id}',
                                amount: ${Number(0)} + Number('${amount}'),
                                method,
                                payer_mobile,
                                payer_txn
                            })
                        });
                        const json = await resp.json();
                        if (resp.ok && json.success) {
                            document.getElementById('formSection').style.display='none';
                            document.getElementById('doneSection').style.display='block';
                        } else {
                            alert(json.error || 'Failed to submit payment');
                        }
                    } catch (e) {
                        alert('Network error submitting payment');
                    }
                });
            </script>
        </body>
        </html>
    `);
});

// Manual payment APIs
app.post('/api/manual-payments', (req, res) => {
    try {
        const { booking_id, tran_id, amount, method, payer_mobile, payer_txn } = req.body || {};
        if (!tran_id || !amount || !method || !payer_mobile || !payer_txn) {
            return res.status(400).json({ success:false, error:'Missing required fields' });
        }

        const findSql = booking_id ? 'SELECT * FROM bookings WHERE id = ?' : 'SELECT * FROM bookings WHERE tran_id = ?';
        const findVal = booking_id ? [booking_id] : [tran_id];

        db.get(findSql, findVal, (err, booking) => {
            if (err) return res.status(500).json({ success:false, error:'Database error' });
            if (!booking) return res.status(404).json({ success:false, error:'Booking not found' });

            const bId = booking.id;

            if (!booking.tran_id) {
                db.run('UPDATE bookings SET tran_id = ?, payment_status = "review" WHERE id = ?', [tran_id, bId]);
            } else {
                db.run('UPDATE bookings SET payment_status = "review" WHERE id = ?', [bId]);
            }

            db.run(`INSERT INTO payments (booking_id, tran_id, amount, method, payer_mobile, status)
                    VALUES (?, ?, ?, ?, ?, 'pending')`,
                [bId, tran_id, amount, method, payer_mobile],
                function(insErr) {
                    if (insErr) return res.status(500).json({ success:false, error:'Error creating payment record' });
                    const details = { payer_txn, method, payer_mobile, amount };
                    db.run(`UPDATE bookings SET payment_details = ? WHERE id = ?`, [JSON.stringify(details), bId]);
                    return res.json({ success:true, id:this.lastID });
                });
        });
    } catch (e) {
        res.status(500).json({ success:false, error:'Server error' });
    }
});

app.get('/api/manual-payments', (req, res) => {
    const sql = `
        SELECT p.*, b.user_id, b.id as booking_id, b.check_in_date, b.check_out_date
        FROM payments p
        LEFT JOIN bookings b ON b.id = p.booking_id
        ORDER BY p.created_at DESC
    `;
    db.all(sql, (err, rows) => {
        if (err) return res.status(500).json({ error:'Database error' });
        res.json(rows);
    });
});

app.post('/api/manual-payments/:id/approve', (req, res) => {
    const { id } = req.params;
    db.get('SELECT * FROM payments WHERE id = ?', [id], (err, p) => {
        if (err || !p) return res.status(404).json({ error:'Payment not found' });
        // Get booking to determine user to notify
        db.get('SELECT * FROM bookings WHERE id = ?', [p.booking_id], (bErr, booking) => {
            if (bErr || !booking) return res.status(404).json({ error: 'Booking not found' });
            db.run('UPDATE payments SET status = "approved", updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
            db.run('UPDATE bookings SET payment_status = "completed", status = "confirmed" WHERE id = ?', [p.booking_id], function(uErr){
                if (uErr) return res.status(500).json({ error:'Failed to update booking' });
                const title = 'Payment Approved';
                const message = `Your payment for booking #${p.booking_id} has been approved. Transaction: ${p.tran_id || ''}`;
                db.run('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)', [booking.user_id, title, message], function(nErr){
                    if (nErr) return res.status(500).json({ error:'Failed to create notification' });
                    res.json({ success:true });
                });
            });
        });
    });
});

app.post('/api/manual-payments/:id/reject', (req, res) => {
    const { id } = req.params;
    db.get('SELECT * FROM payments WHERE id = ?', [id], (err, p) => {
        if (err || !p) return res.status(404).json({ error:'Payment not found' });
        db.run('UPDATE payments SET status = "rejected", updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
        db.run('UPDATE bookings SET payment_status = "failed" WHERE id = ?', [p.booking_id], function(uErr){
            if (uErr) return res.status(500).json({ error:'Failed to update booking' });
            res.json({ success:true });
        });
    });
});

// Notifications APIs
app.get('/api/notifications', (req, res) => {
    const { user_id } = req.query;
    if (!user_id) return res.status(400).json({ error: 'user_id required' });
    const sql = `
        SELECT id, title, message, is_read, created_at
        FROM notifications
        WHERE user_id = ?
        ORDER BY is_read ASC, created_at DESC
    `;
    db.all(sql, [user_id], (err, rows) => {
        if (err) return res.status(500).json({ error: 'Database error' });
        res.json(rows);
    });
});

app.post('/api/notifications/:id/read', (req, res) => {
    const { id } = req.params;
    db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', [id], function(err) {
        if (err) return res.status(500).json({ error: 'Database error' });
        res.json({ success: true });
    });
});

app.post('/api/notifications/read-all', (req, res) => {
    const { user_id } = req.body || {};
    if (!user_id) return res.status(400).json({ error: 'user_id required' });
    db.run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [user_id], function(err) {
        if (err) return res.status(500).json({ error: 'Database error' });
        res.json({ success: true });
    });
});

// Payment validation
app.post('/api/payment/validate', (req, res) => {
    const { tran_id, status, amount } = req.body;
    
    // Update booking status
        const payment_status = status === 'VALID' ? 'completed' : 'failed';
        
        db.run(`UPDATE bookings SET payment_status = ?, payment_details = ? WHERE tran_id = ?`, 
            [payment_status, JSON.stringify(req.body), tran_id], function(err) {
                if (err) {
                    return res.status(500).json({ error: 'Database error' });
                }
                
                res.json({
                    success: true,
                    status: payment_status,
                    message: payment_status === 'completed' ? 'Payment successful' : 'Payment failed'
                });
            }
        );
});

// Payment callback routes
app.get('/payment/success', (req, res) => {
    const { tran_id, status, amount } = req.query;
    
    // Update payment status
    db.run(`UPDATE bookings SET payment_status = 'completed', payment_details = ? WHERE tran_id = ?`, 
        [JSON.stringify(req.query), tran_id]);
    
    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Payment Success - LuxStay Hotel</title>
            <style>
                body { 
                    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
                    background: linear-gradient(135deg, #28a745 0%, #20c997 100%);
                    min-height: 100vh;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    margin: 0;
                }
                .success-container {
                    background: white;
                    border-radius: 15px;
                    box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                    padding: 40px;
                    text-align: center;
                    max-width: 500px;
                    width: 90%;
                }
                .success-icon {
                    font-size: 80px;
                    color: #28a745;
                    margin-bottom: 20px;
                }
                h1 { color: #28a745; margin-bottom: 10px; }
                p { color: #666; margin-bottom: 20px; }
                .amount { font-size: 24px; color: #28a745; font-weight: bold; }
                .btn {
                    background: #28a745;
                    color: white;
                    padding: 12px 30px;
                    border: none;
                    border-radius: 8px;
                    text-decoration: none;
                    display: inline-block;
                    margin: 10px;
                    transition: background 0.3s;
                }
                .btn:hover { background: #218838; }
            </style>
        </head>
        <body>
            <div class="success-container">
                <div class="success-icon">✅</div>
            <h1>Payment Successful!</h1>
            <p>Your booking has been confirmed.</p>
                <p><strong>Transaction ID:</strong> ${tran_id}</p>
                <p><strong>Amount:</strong> <span class="amount">৳${amount}</span></p>
                <p>A confirmation email has been sent to your email address.</p>
                <a href="/" class="btn">Return to Hotel</a>
                <button class="btn" onclick="window.close()">Close Window</button>
            </div>
        </body>
        </html>
    `);
});

app.get('/payment/fail', (req, res) => {
    const { tran_id, status, amount } = req.query;
    
    // Update payment status
    db.run(`UPDATE bookings SET payment_status = 'failed', payment_details = ? WHERE tran_id = ?`, 
        [JSON.stringify(req.query), tran_id]);
    
    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Payment Failed - LuxStay Hotel</title>
            <style>
                body { 
                    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
                    background: linear-gradient(135deg, #dc3545 0%, #fd7e14 100%);
                    min-height: 100vh;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    margin: 0;
                }
                .fail-container {
                    background: white;
                    border-radius: 15px;
                    box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                    padding: 40px;
                    text-align: center;
                    max-width: 500px;
                    width: 90%;
                }
                .fail-icon {
                    font-size: 80px;
                    color: #dc3545;
                    margin-bottom: 20px;
                }
                h1 { color: #dc3545; margin-bottom: 10px; }
                p { color: #666; margin-bottom: 20px; }
                .btn {
                    background: #dc3545;
                    color: white;
                    padding: 12px 30px;
                    border: none;
                    border-radius: 8px;
                    text-decoration: none;
                    display: inline-block;
                    margin: 10px;
                    transition: background 0.3s;
                }
                .btn:hover { background: #c82333; }
            </style>
        </head>
        <body>
            <div class="fail-container">
                <div class="fail-icon">❌</div>
            <h1>Payment Failed!</h1>
            <p>Your payment was not successful.</p>
                <p><strong>Transaction ID:</strong> ${tran_id}</p>
                <p><strong>Amount:</strong> ৳${amount}</p>
                <p>Please try again or contact support.</p>
                <a href="/" class="btn">Return to Hotel</a>
                <button class="btn" onclick="window.close()">Close Window</button>
            </div>
        </body>
        </html>
    `);
});

app.get('/payment/cancel', (req, res) => {
    const { tran_id, status, amount } = req.query;
    
    // Update payment status
    db.run(`UPDATE bookings SET payment_status = 'cancelled', payment_details = ? WHERE tran_id = ?`, 
        [JSON.stringify(req.query), tran_id]);
    
    res.send(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Payment Cancelled - LuxStay Hotel</title>
            <style>
                body { 
                    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
                    background: linear-gradient(135deg, #6c757d 0%, #495057 100%);
                    min-height: 100vh;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    margin: 0;
                }
                .cancel-container {
                    background: white;
                    border-radius: 15px;
                    box-shadow: 0 20px 40px rgba(0,0,0,0.1);
                    padding: 40px;
                    text-align: center;
                    max-width: 500px;
                    width: 90%;
                }
                .cancel-icon {
                    font-size: 80px;
                    color: #6c757d;
                    margin-bottom: 20px;
                }
                h1 { color: #6c757d; margin-bottom: 10px; }
                p { color: #666; margin-bottom: 20px; }
                .btn {
                    background: #6c757d;
                    color: white;
                    padding: 12px 30px;
                    border: none;
                    border-radius: 8px;
                    text-decoration: none;
                    display: inline-block;
                    margin: 10px;
                    transition: background 0.3s;
                }
                .btn:hover { background: #5a6268; }
            </style>
        </head>
        <body>
            <div class="cancel-container">
                <div class="cancel-icon">⏸️</div>
            <h1>Payment Cancelled!</h1>
            <p>Your payment was cancelled.</p>
                <p><strong>Transaction ID:</strong> ${tran_id}</p>
                <p><strong>Amount:</strong> ৳${amount}</p>
                <p>You can try again anytime.</p>
                <a href="/" class="btn">Return to Hotel</a>
                <button class="btn" onclick="window.close()">Close Window</button>
            </div>
        </body>
        </html>
    `);
});

// Test route to verify SSL Commerz configuration
app.get('/api/test-ssl-config', (req, res) => {
    const gateway_url = 'https://sandbox.sslcommerz.com/gwprocess/v4/gw.php';
    res.json({
        message: 'SSL Commerz Configuration Test',
        store_id: SSL_COMMERZ_CONFIG.store_id,
        is_sandbox: SSL_COMMERZ_CONFIG.is_sandbox,
        gateway_url: gateway_url,
        env_variables: {
            SSL_STORE_ID: process.env.SSL_STORE_ID,
            SSL_STORE_PASSWORD: process.env.SSL_STORE_PASSWORD,
            SSL_IS_SANDBOX: process.env.SSL_IS_SANDBOX
        }
    });
});

// ================= CONTACT MESSAGES =================
app.post('/api/contact-messages', (req, res) => {
    const { name, email, subject, message } = req.body;

    if (!name || !email || !subject || !message) {
        return res.status(400).json({ error: 'All fields are required' });
    }

    db.run(
        `INSERT INTO contact_messages (name, email, subject, message)
         VALUES (?, ?, ?, ?)`,
        [name, email, subject, message],
        function (err) {
            if (err) {
                console.error('Contact insert error:', err);
                return res.status(500).json({ error: 'Database error' });
            }
            res.json({ success: true });
        }
    );
});

// Get all contact messages (newest first)
app.get('/api/contact-messages', (req, res) => {
    db.all(
        'SELECT id, name, email, subject, message, created_at FROM contact_messages ORDER BY created_at DESC',
        (err, rows) => {
            if (err) {
                console.error('Contact select error:', err);
                return res.status(500).json({ error: 'Database error' });
            }
            res.json(rows);
        }
    );
});

// Delete a contact message
app.delete('/api/contact-messages/:id', (req, res) => {
    const { id } = req.params;
    db.run('DELETE FROM contact_messages WHERE id = ?', [id], function (err) {
        if (err) {
            console.error('Contact delete error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        res.json({ success: true, deleted: this.changes });
    });
});

app.get('/api/contact-messages', (req, res) => {
    db.all(
        'SELECT id, name, email, subject, message, created_at FROM contact_messages ORDER BY created_at DESC',
        (err, rows) => {
            if (err) {
                console.error('Contact select error:', err);
                return res.status(500).json({ error: 'Database error' });
            }
            res.json(rows);
        }
    );
});

app.delete('/api/contact-messages/:id', (req, res) => {
    db.run('DELETE FROM contact_messages WHERE id = ?', [req.params.id], function (err) {
        if (err) {
            console.error('Contact delete error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        res.json({ success: true, deleted: this.changes });
    });
});




// Serve static files from parent directory (after all API routes)
app.use(express.static(path.join(__dirname, '..')));

// Start server
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Payment gateway available at: ${BASE_URL}/payment/gateway`);
});