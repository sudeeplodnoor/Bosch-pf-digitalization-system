# Bosch PF Withdrawal Application

A digitalized application system for Bosch Employees' (Bangalore) Provident Fund (PF) Trust non-refundable withdrawals.

## Features
- **Digital Signatures**: Integration with signature pads for applicants and office trustees.
- **Document Management**: Upload and view supporting documents (Education, Marriage, Illness).
- **Status Check**: Applicants can track their application status using their PF number.
- **Admin Workflow**: Password-protected office section for application review, sanctioning, and approval.
- **PDF Generation**: Generate and download the official application form as a PDF.

## Technology Stack
- **Backend**: Python (Flask)
- **Database**: SQLite3
- **Frontend**: HTML5, Vanilla CSS, JavaScript
- **Libraries**: html2pdf.js for PDF generation

## Setup and Installation

1. **Prerequisites**: Ensure you have Python installed.
2. **Install Dependencies**:
   ```bash
   pip install flask
   ```
3. **Run the Server**:
   ```bash
   python server.py
   ```
4. **Access the App**: Open your browser and navigate to `http://localhost:5000`.
