# QueryGuard — Stop the SQL Injection

**BMSCE Cybersecurity Skill Lab Project**  
An interactive full-stack security lab demonstrating how SQL injection (SQLi) vulnerabilities occur in authentication workflows, how parameterized queries eliminate them at the code level, and how sanitized security audit telemetry is captured using a local Google Cloud emulator (**Floci**).

---

## Tech Stack

| Layer | Technology | Local Port |
| :--- | :--- | :--- |
| **Frontend** | React (Vite) | `5173` |
| **Backend** | Node.js / Express | `5000` |
| **Database** | MySQL (`queryguard_lab`) | `3306` |
| **Cloud Telemetry Emulator** | Floci (`floci/floci-gcp`) via Docker | `4588` |

---

## Architecture Overview

1. **React Portal (`localhost:5173`):** BMSCE-themed login interface featuring a real-time **QueryGuard Defense Toggle** (`INACTIVE` vs. `ACTIVE`) and built-in payload testing controls.
2. **Express Backend (`localhost:5000`):** Routes login requests based on the active defense mode, flags suspicious SQL syntax, and strips sensitive fields (passwords) before emitting telemetry.
3. **MySQL Database (`queryguard_lab`):** Stores test accounts (`admin` and `student1`) for live query execution.
4. **Floci GCP Emulator (`queryguard-floci-gcp` on `localhost:4588`):** Receives sanitized JSON audit events over HTTP without requiring a live Google Cloud account or paid billing tier.

---

## Vulnerable Baseline vs. Secure Remediation

### Vulnerable Mode (`QueryGuard INACTIVE`)
User input is concatenated directly into the SQL command string:
```javascript
const query = `SELECT id, username, role FROM users WHERE username = '${username}' AND password = '${password}'`;
db.query(query, callback);
```
* **Impact:** Submitting `admin' OR '1'='1` alters query logic and grants unauthorized **Administrator** access.

### Secure Mode (`QueryGuard ACTIVE`)
Prepared statements with placeholders (`?`) separate SQL structure from user data:
```javascript
const query = 'SELECT id, username, role FROM users WHERE username = ? AND password = ?';
db.query(query, [username, password], callback);
```
* **Impact:** The payload is treated strictly as literal string data and the login attempt is **Denied**.

---

## Local Cloud Telemetry (Floci + Docker)

Every login attempt triggers `emitFlociAuditEvent()` in `server.js`, sending a redacted JSON payload to `http://localhost:4588/queryguard/events`:

```json
{
  "timestamp": "2026-12-30T12:00:00.000Z",
  "emulatorMode": "floci-gcp",
  "queryGuardEnabled": true,
  "outcome": "DENIED",
  "role": null,
  "suspiciousInput": true
}
```

* **Privacy by Design:** Plaintext passwords are **never** logged or transmitted.
* **Resilient Fallback:** The HTTP request uses a `1.5s` timeout inside a `try/catch` block so the app stays responsive even if the Docker container is stopped.

---

## Getting Started (Local Setup)

### 1. Prerequisites
* Node.js & npm
* Docker Desktop
* MySQL Server (local installation or Docker `mysql:8.0`)

### 2. Start Floci GCP Emulator
If creating the container for the first time:
```powershell
docker run -d --name queryguard-floci-gcp -p 4588:4588 floci/floci-gcp
```
If the container already exists:
```powershell
docker start queryguard-floci-gcp
docker ps
```

### 3. Configure Database (`queryguard_lab`)
Ensure MySQL is running on port `3306`, then create the database and seed test accounts:
```sql
CREATE DATABASE IF NOT EXISTS queryguard_lab;
USE queryguard_lab;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL,
  password VARCHAR(100) NOT NULL,
  role VARCHAR(50) NOT NULL
);

INSERT INTO users (username, password, role) VALUES
  ('admin', 'admin123', 'Administrator'),
  ('student1', 'pass123', 'Student');
```

### 4. Environment Variables
Create a `.env` file inside `vulnerable_app/` (excluded from Git via `.gitignore`):
```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=queryguard_lab
PORT=5000
FLOCI_ENDPOINT=http://localhost:4588/queryguard/events
```

### 5. Run Backend & Frontend
**Terminal 1 (Express Backend):**
```powershell
cd vulnerable_app
npm install
nodemon server.js
```

**Terminal 2 (React Frontend):**
```powershell
cd vulnerable_app/client
npm install
npm run dev
```
Open `http://localhost:5173/` in your browser.

---

## Verification Matrix

| Test Case | QueryGuard State | Query Type | `suspiciousInput` | Outcome |
| :--- | :--- | :--- | :--- | :--- |
| `admin' OR '1'='1` | **INACTIVE** | String Concatenation | `true` | **GRANTED** (SQLi Bypass) |
| `student1` (Valid) | **INACTIVE** | String Concatenation | `false` | **GRANTED** (Normal) |
| `admin' OR '1'='1` | **ACTIVE** | Parameterized (`?`) | `true` | **DENIED** (Blocked) |
| `student1` (Valid) | **ACTIVE** | Parameterized (`?`) | `false` | **GRANTED** (Normal) |

---

## Scope & Limitations
* **Local Emulation Only:** Cloud telemetry is routed to a **local Floci GCP emulator container** (`localhost:4588`) for safe lab demonstration—not a live production Google Cloud deployment.
* **Educational Purpose:** The vulnerable mode exists strictly inside a controlled local environment to demonstrate SQL injection mechanics and mitigation.