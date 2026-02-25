import requests
import json

base_url = 'http://localhost:5000/api/status'

def test_status(pf_no, description):
    print(f"\nTesting: {description} (PF: {pf_no})")
    try:
        res = requests.get(base_url, params={'pf_no': pf_no})
        print(f"Status Code: {res.status_code}")
        print(f"Response: {res.json()}")
    except Exception as e:
        print(e)

# Test Cases
# 1. Invalid Input
test_status('', "Empty PF")

# 2. Not Found
test_status('999999', "Non-existent PF")

# 3. Found (Sudeep - Approved)
test_status('km/20/x30456', "Valid PF (Sudeep - Approved)")

# 4. Found (Sandeep - Pending)
test_status('km/20x/32056', "Valid PF (Sandeep - Pending)") 
