/** Same program as examples/two_sum_pairs/slow.cpp */
export const EXAMPLE = {
  name: "Count pairs with a given sum",
  source: `#include <iostream>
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
`,
  inputs: ["5 6\n1 5 3 3 2\n"],
  constraints: "1 <= n <= 30000, 0 <= a[i] <= 1000000000",
};
