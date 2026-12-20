import type { VivaLanguage } from "./viva";

export interface CodeSnippet {
  id: string;
  language: VivaLanguage;
  label: string;
  code: string;
}

export const LANGUAGE_LABELS: Record<VivaLanguage, string> = {
  c: "C",
  python: "Python",
  sql: "SQL",
  java: "Java",
};

export const PRESET_SNIPPETS: CodeSnippet[] = [
  {
    id: "c-pointers-swap",
    language: "c",
    label: "Pointers Swap",
    code: `#include <stdio.h>

void swap(int *a, int *b) {
    if (a == NULL || b == NULL || a == b) {
        return;
    }
    int temp = *a;
    *a = *b;
    *b = temp;
}

int main(void) {
    int x = 10, y = 25;
    swap(&x, &y);
    printf("x=%d, y=%d\\n", x, y);
    return 0;
}`,
  },
  {
    id: "c-recursive-factorial",
    language: "c",
    label: "Recursive Factorial",
    code: `#include <stdio.h>

unsigned long long factorial(unsigned int n) {
    if (n <= 1) {
        return 1ULL;
    }
    return n * factorial(n - 1);
}

int main(void) {
    unsigned int num = 6;
    printf("%u! = %llu\\n", num, factorial(num));
    return 0;
}`,
  },
  {
    id: "c-string-reversal",
    language: "c",
    label: "String Reversal",
    code: `#include <stdio.h>
#include <string.h>

void reverse_in_place(char *str) {
    if (str == NULL) return;
    size_t left = 0;
    size_t right = strlen(str);
    if (right == 0) return;
    right--;
    while (left < right) {
        char tmp = str[left];
        str[left++] = str[right];
        str[right--] = tmp;
    }
}`,
  },
  {
    id: "python-binary-search",
    language: "python",
    label: "Binary Search",
    code: `def binary_search(nums: list[int], target: int) -> int:
    left, right = 0, len(nums) - 1
    while left <= right:
        mid = left + (right - left) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            left = mid + 1
        else:
            right = mid - 1
    return -1`,
  },
  {
    id: "python-lru-fib",
    language: "python",
    label: "Memoized Fibonacci",
    code: `from functools import lru_cache

@lru_cache(maxsize=None)
def fib(n: int) -> int:
    if n < 0:
        raise ValueError("n must be non-negative")
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)`,
  },
  {
    id: "sql-top-earners",
    language: "sql",
    label: "Top Department Earners",
    code: `WITH ranked_salaries AS (
    SELECT
        e.id,
        e.name,
        d.name AS department,
        e.salary,
        DENSE_RANK() OVER (
            PARTITION BY e.department_id
            ORDER BY e.salary DESC
        ) AS salary_rank
    FROM employees e
    JOIN departments d ON d.id = e.department_id
)
SELECT department, name, salary
FROM ranked_salaries
WHERE salary_rank <= 3;`,
  },
  {
    id: "java-thread-safe-singleton",
    language: "java",
    label: "DCL Singleton",
    code: `public final class ConfigManager {
    private static volatile ConfigManager instance;
    private final String env;

    private ConfigManager(String env) {
        this.env = env;
    }

    public static ConfigManager getInstance(String env) {
        if (instance == null) {
            synchronized (ConfigManager.class) {
                if (instance == null) {
                    instance = new ConfigManager(env);
                }
            }
        }
        return instance;
    }
}`,
  },
];
