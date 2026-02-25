import requests
import json

base_url = 'http://localhost:5000/api/history'

def test_search(params, description):
    print(f"\nTesting: {description}")
    try:
        res = requests.get(base_url, params=params)
        print(f"Status: {res.status_code}")
        data = res.json()
        print(f"Count: {len(data)}")
        for item in data:
            print(f" - {item['name']} ({item['dept']}) - Amt: {item['amount']} - Date: {item['approved_at']}")
    except Exception as e:
        print(e)

# Test Cases
test_search({}, "No Filter (All)")
test_search({'search': 'John'}, "Search 'John'") # Replace with known name if any
test_search({'min_amount': '1000'}, "Min Amount 1000")
test_search({'max_amount': '500'}, "Max Amount 500")
