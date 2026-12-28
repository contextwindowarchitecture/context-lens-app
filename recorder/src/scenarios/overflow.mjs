// Two long test logs meet a small context window, then the model is switched to the same model
// with a smaller window.

const CASES = 24;
const pad = (n) => String(n).padStart(2, "0");

// The parser keeps the spaces around keys and values, so every test below fails.
const PARSER = `def parse(text):
    pairs = {}
    for line in text.splitlines():
        if "=" in line:
            key, value = line.split("=", 1)
            pairs[key] = value
    return pairs
`;

const TESTS = `import unittest

from src.parser import parse


class ParserTest(unittest.TestCase):
${Array.from({ length: CASES }, (_, index) => {
  const n = pad(index + 1);
  return `    def test_case_${n}(self):\n        self.assertEqual(parse(" key_${n} = value_${n} "), {"key_${n}": "value_${n}"})\n`;
}).join("\n")}

if __name__ == "__main__":
    unittest.main()
`;

export default {
  id: "overflow",
  title: "Overflow",
  summary:
    "Two long test logs meet a small context window. See what is shortened or left out, and when the call is refused.",
  payoff: "Refuse, don't silently truncate.",
  estimatedSeconds: 40,
  runtime: "coding-agent",
  models: {
    "scripted-model": { name: "Scripted model", contextWindow: 8192, maxTokens: 1024 },
    // The same scripted model, configured with a smaller context window.
    "scripted-model-small": {
      name: "Scripted model, small window",
      contextWindow: 2048,
      maxTokens: 1024,
    },
  },
  // Pi's defaults reserve 16,384 tokens and keep 20,000, more than this model's whole window.
  settings: { compaction: { enabled: true, reserveTokens: 1024, keepRecentTokens: 1024 } },
  piNote:
    "Pi ran with no context files, skills or other extensions. Without the extension its compaction was set to reserve 1,024 tokens and keep 1,024, because its defaults exceed this model's window. With the extension its compaction was off. The last call uses the same scripted model configured with a 2,048-token window.",
  repo: {
    "README.md":
      "# confparse\n\nA small config parser. Run python3 -m unittest to run the tests.\n",
    "src/__init__.py": "",
    "tests/__init__.py": "",
    "src/parser.py": PARSER,
    "tests/test_parser.py": TESTS,
  },
  steps: [
    { prompt: "Why are the tests failing?" },
    { prompt: "Summarize what you found.", model: "scripted-model-small" },
  ],
  // The only commands a recording of this scenario runs (see gate.mjs).
  allow: { commands: ["python3 -m unittest", "python3 -m unittest -v"] },
  // What the scripted model answers when Pi asks it to summarize older messages.
  compactionSummary:
    "The user asked why the tests fail. Running python3 -m unittest showed all 24 tests in tests/test_parser.py failing with AssertionError: parse() returns keys and values with their surrounding spaces.",
  calls: [
    {
      title: "User asks why the tests fail",
      reply: {
        text: "I will read the tests first.",
        toolCalls: [{ id: "toolu_0001", name: "read", input: { path: "tests/test_parser.py" } }],
      },
    },
    {
      title: "Agent reads the tests",
      reply: {
        text: "Running them.",
        toolCalls: [{ id: "toolu_0002", name: "bash", input: { command: "python3 -m unittest" } }],
      },
    },
    {
      title: "The test run returns a long log",
      reply: {
        text: "Every test fails. Running again with test names.",
        toolCalls: [
          { id: "toolu_0003", name: "bash", input: { command: "python3 -m unittest -v" } },
        ],
      },
    },
    {
      title: "A second long log arrives",
      reply: {
        text: "Reading the parser.",
        toolCalls: [{ id: "toolu_0004", name: "read", input: { path: "src/parser.py" } }],
      },
    },
    {
      title: "Agent reads the parser",
      reply: {
        text: "parse() does not strip spaces around keys and values, so all 24 tests fail.",
      },
    },
    {
      title: "The model's window shrinks",
      reply: { text: "All 24 parser tests fail because parse() keeps surrounding spaces." },
    },
  ],
  annotations: [],
  faults: [],
};
