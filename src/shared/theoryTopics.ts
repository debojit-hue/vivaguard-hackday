export interface TheorySubject {
  id: string;
  label: string;
  topics: string[];
}

export const THEORY_SUBJECTS: TheorySubject[] = [
  {
    id: "programming",
    label: "Programming",
    topics: [
      "Pointers & Memory",
      "Recursion",
      "Storage Classes",
      "Exceptions & Generics",
      "Pass-by-Value vs Reference",
      "malloc vs calloc",
    ],
  },
  {
    id: "dsa",
    label: "Data Structures & Algorithms",
    topics: [
      "Stacks & Queues",
      "Linked Lists",
      "Trees & BST",
      "Graph Traversal",
      "Sorting & Hashing",
      "Dynamic Programming",
    ],
  },
  {
    id: "dbms-sql",
    label: "DBMS & SQL",
    topics: ["Normalization", "ACID", "Indexing", "Joins", "Transactions & Locks"],
  },
  {
    id: "operating-systems",
    label: "Operating Systems",
    topics: [
      "Deadlocks",
      "Scheduling",
      "Paging & Virtual Memory",
      "Threads & Processes",
      "Semaphores & Mutex",
    ],
  },
  {
    id: "computer-networks",
    label: "Computer Networks",
    topics: [
      "TCP vs UDP",
      "OSI & TCP/IP",
      "HTTP & DNS",
      "Congestion Control",
      "Subnetting & Routing",
    ],
  },
  {
    id: "oops-system-design",
    label: "OOPs & System Design",
    topics: [
      "Polymorphism",
      "Inheritance vs Composition",
      "SOLID Principles",
      "Caching & Load Balancing",
      "CAP Theorem",
    ],
  },
  {
    id: "toc-compilers",
    label: "Theory of Computation & Compilers",
    topics: [
      "DFA & NFA",
      "Context-Free Grammars",
      "Turing Machines",
      "Lexing & Parsing",
      "AST & Code Generation",
    ],
  },
];
