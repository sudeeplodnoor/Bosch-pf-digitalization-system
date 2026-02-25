import sqlite3
import json
import os
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory

app = Flask(__name__)
DB_FILE = 'applications.db'

def get_db_connection():
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db_connection()
    c = conn.cursor()
    # Table for Pending Applications
    c.execute('''
        CREATE TABLE IF NOT EXISTS pending_apps (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            data TEXT NOT NULL,
            submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    # Table for Approved History
    c.execute('''
        CREATE TABLE IF NOT EXISTS approved_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            original_id INTEGER,
            data TEXT NOT NULL,
            approved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    conn.commit()
    conn.close()

# Initialize DB on start
init_db()

@app.after_request
def after_request(response):
    response.headers.add('Access-Control-Allow-Origin', '*')
    response.headers.add('Access-Control-Allow-Headers', 'Content-Type,Authorization')
    response.headers.add('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,OPTIONS')
    return response

@app.route('/')
def index():
    return send_from_directory('.', 'index.html')

@app.route('/<path:filename>')
def serve_static(filename):
    return send_from_directory('.', filename)

# API: Submit Application
@app.route('/api/submit', methods=['POST'])
def submit_application():
    try:
        data = request.json
        if not data:
            return jsonify({'status': 'error', 'message': 'No data provided'}), 400
        conn = get_db_connection()
        c = conn.cursor()
        c.execute('INSERT INTO pending_apps (data) VALUES (?)', (json.dumps(data),))
        conn.commit()
        conn.close()
        return jsonify({'status': 'success', 'message': 'Application submitted successfully'}), 201
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500

# API: Get Pending Applications
@app.route('/api/pending', methods=['GET'])
def get_pending():
    conn = get_db_connection()
    apps = conn.execute('SELECT * FROM pending_apps ORDER BY id ASC').fetchall()
    conn.close()
    
    # Check if empty
    if not apps:
        return jsonify([])

    result = []
    for app in apps:
        try:
            app_data = json.loads(app['data'])
            if not isinstance(app_data, dict):
                 continue
            # Inject the DB ID into the data object for frontend reference
            app_data['db_id'] = app['id'] 
            result.append(app_data)
        except (json.JSONDecodeError, TypeError):
            continue
        
    return jsonify(result)

# API: Approve Application (Move to History)
@app.route('/api/approve', methods=['POST'])
def approve_application():
    try:
        req = request.json
        if not req:
            return jsonify({'status': 'error', 'message': 'No data provided'}), 400
            
        db_id = req.get('db_id')
        
        if not db_id:
             return jsonify({'status': 'error', 'message': 'Missing DB ID'}), 400

        conn = get_db_connection()
        # Get the app first
        app_row = conn.execute('SELECT * FROM pending_apps WHERE id = ?', (db_id,)).fetchone()
        
        if not app_row:
            conn.close()
            return jsonify({'status': 'error', 'message': 'Application not found'}), 404

        # Insert into History - Use the NEW data from request which includes Office details
        conn.execute('INSERT INTO approved_history (original_id, data) VALUES (?, ?)', 
                     (app_row['id'], json.dumps(req)))
        
        # Delete from Pending
        conn.execute('DELETE FROM pending_apps WHERE id = ?', (db_id,))
        
        conn.commit()
        conn.close()
        return jsonify({'status': 'success', 'message': 'Application approved'}), 200
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500

# API: Discard Application
@app.route('/api/discard', methods=['POST'])
def discard_application():
    try:
        req = request.json
        if not req:
            return jsonify({'status': 'error', 'message': 'No data provided'}), 400

        db_id = req.get('db_id')
        
        if not db_id:
             return jsonify({'status': 'error', 'message': 'Missing DB ID'}), 400

        conn = get_db_connection()
        conn.execute('DELETE FROM pending_apps WHERE id = ?', (db_id,))
        conn.commit()
        conn.close()
        return jsonify({'status': 'success', 'message': 'Application discarded'}), 200
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500

# API: Get History (with Search & Filter)
@app.route('/api/history', methods=['GET'])
def get_history():
    conn = get_db_connection()
    
    # Get Query Params
    search_term = request.args.get('search', '').lower()
    start_date = request.args.get('start_date')
    end_date = request.args.get('end_date')
    min_amt = request.args.get('min_amount')
    max_amt = request.args.get('max_amount')

    # Base Query
    query = 'SELECT * FROM approved_history'
    params = []
    conditions = []

    # Date Filter (on approved_at)
    if start_date:
        conditions.append('date(approved_at) >= ?')
        params.append(start_date)
    if end_date:
        conditions.append('date(approved_at) <= ?')
        params.append(end_date)

    # Build SQL
    if conditions:
        query += ' WHERE ' + ' AND '.join(conditions)
    
    query += ' ORDER BY approved_at DESC'

    rows = conn.execute(query, params).fetchall()
    conn.close()
    
    result = []
    for row in rows:
        try:
            app_data = json.loads(row['data'])
            if not isinstance(app_data, dict):
                continue
            
            # Extract fields for filtering
            name = app_data.get('name', '').lower()
            pf_no = app_data.get('pf_no', '').lower()
            dept = app_data.get('dept', '').lower()
            
            # Amount Logic (Sanctioned > Required)
            amt_val = app_data.get('amount_sanctioned')
            if not amt_val:
                amt_val = app_data.get('amount_required', 0)
            try:
                amount = float(amt_val)
            except:
                amount = 0.0

            # 1. Search Filter (Python-side for JSON fields)
            if search_term:
                if (search_term not in name and 
                    search_term not in pf_no and 
                    search_term not in dept):
                    continue

            # 2. Amount Filter (Python-side)
            if min_amt and amount < float(min_amt):
                continue
            if max_amt and amount > float(max_amt):
                continue

            # Add metadata
            result.append({
                'id': row['id'],
                'name': app_data.get('name', 'Unknown'),
                'dept': app_data.get('dept', 'N/A'),
                'approved_at': row['approved_at'],
                'amount': amount
            })
        except (json.JSONDecodeError, TypeError, ValueError):
             continue
        
    return jsonify(result)

# API: Get Specific History Item
@app.route('/api/history/<int:id>', methods=['GET'])
def get_history_item(id):
    conn = get_db_connection()
    app_row = conn.execute('SELECT * FROM approved_history WHERE id = ?', (id,)).fetchone()
    conn.close()
    
    if not app_row:
        return jsonify({'status': 'error', 'message': 'History item not found'}), 404
        
    app_data = json.loads(app_row['data'])
    # Inject ID
    app_data['db_id'] = app_row['id']
    app_data['original_id'] = app_row['original_id']
    app_data['approved_at'] = app_row['approved_at']
    
    return jsonify(app_data)

# API: Delete History Item
@app.route('/api/history/delete', methods=['POST'])
def delete_history_item():
    try:
        req = request.json
        history_id = req.get('id')
        
        if not history_id:
             return jsonify({'status': 'error', 'message': 'Missing History ID'}), 400

        conn = get_db_connection()
        conn.execute('DELETE FROM approved_history WHERE id = ?', (history_id,))
        conn.commit()
        conn.close()
        return jsonify({'status': 'success', 'message': 'History item deleted'}), 200
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500
# API: Check Application Status
@app.route('/api/status', methods=['GET'])
def check_status():
    pf_no = request.args.get('pf_no')
    if not pf_no:
        return jsonify({'status': 'error', 'message': 'PF Number is required'}), 400
    
    pf_no = pf_no.strip().lower()
    conn = get_db_connection()
    
    # 1. Check Pending
    pending_rows = conn.execute('SELECT data, submitted_at FROM pending_apps').fetchall()
    for row in pending_rows:
        try:
            data = json.loads(row['data'])
            if data.get('pf_no', '').strip().lower() == pf_no:
                conn.close()
                return jsonify({
                    'status': 'found',
                    'state': 'Pending',
                    'name': data.get('name'),
                    'date': row['submitted_at'],
                    'message': 'Application received and is under review.'
                })
        except:
            continue
            
    # 2. Check Approved History
    history_rows = conn.execute('SELECT data, approved_at FROM approved_history ORDER BY approved_at DESC').fetchall()
    for row in history_rows:
        try:
            data = json.loads(row['data'])
            if data.get('pf_no', '').strip().lower() == pf_no:
                conn.close()
                amount = data.get('amount_sanctioned') or data.get('amount_required', 'N/A')
                return jsonify({
                    'status': 'found',
                    'state': 'Approved',
                    'name': data.get('name'),
                    'date': row['approved_at'],
                    'amount': amount,
                    'message': f'Application Approved on {row["approved_at"]}'
                })
        except:
             continue

    conn.close()
    return jsonify({'status': 'not_found', 'message': 'No application found for this PF Number.'}), 404



if __name__ == '__main__':
    print("Starting Flask Server...")
    print("Database: " + os.path.abspath(DB_FILE))
    app.run(host='0.0.0.0', port=5000, debug=True)
