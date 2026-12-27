#include <iostream>
#include <vector>
using namespace std;

// Counts pairs (i < j) with a[i] + a[j] == target. Slow on purpose: O(n^2).
int main() {
    int n;
    long long target;
    cin >> n >> target;
    vector<long long> a(n);
    for (auto& x : a) cin >> x;
    long long count = 0;
    for (int i = 0; i < n; i++)
        for (int j = i + 1; j < n; j++)
            if (a[i] + a[j] == target) count++;
    cout << count << endl;
}
