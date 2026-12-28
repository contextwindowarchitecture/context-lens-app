// The Pi process is stopped after it has sent a request and before any answer arrives, then
// started again on the same storage. Runs on Pi Durable.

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
    def test_pair(self):
        self.assertEqual(parse("a=1"), {"a": "1"})

    def test_spaces(self):
        self.assertEqual(parse(" a = 1 "), {"a": "1"})


if __name__ == "__main__":
    unittest.main()
`;

export default {
  id: "crash-resume",
  title: "Crash and resume",
  summary:
    "Stop the process after a snapshot is stored. On restart the stored snapshot is assembled again. Pi Durable also sent the same request as before.",
  payoff: "Same snapshot. Same bytes.",
  estimatedSeconds: 45,
  runtime: "durable",
  models: { "scripted-model": { name: "Scripted model", contextWindow: 16384, maxTokens: 1024 } },
  settings: {},
  piNote:
    "The system prompt and tools are those of the coding-agent example that ships with Pi Durable. The process was stopped with SIGKILL once the server had received the request of turn 4, then started again on the same SQLite storage.",
  repo: {
    "README.md":
      "# confparse\n\nA small config parser. Run python3 -m unittest to run the tests.\n",
    "src/__init__.py": "",
    "tests/__init__.py": "",
    "src/parser.py": PARSER,
    "tests/test_parser.py": TESTS,
  },
  steps: [{ prompt: "One parser test fails. Find out why." }],
  // The only commands a recording of this scenario runs (see gate.mjs).
  allow: { commands: ["python3 -m unittest"] },
  calls: [
    {
      title: "User asks about a failing test",
      reply: {
        text: "I will run the tests.",
        toolCalls: [{ id: "toolu_0001", name: "bash", input: { command: "python3 -m unittest" } }],
      },
    },
    {
      title: "Agent runs the tests",
      reply: {
        text: "test_spaces fails. Reading the test.",
        toolCalls: [{ id: "toolu_0002", name: "read", input: { path: "tests/test_parser.py" } }],
      },
    },
    {
      title: "Agent reads the test",
      reply: {
        text: "Reading the parser.",
        toolCalls: [{ id: "toolu_0003", name: "read", input: { path: "src/parser.py" } }],
      },
    },
    { title: "Agent reads the parser; the process is stopped", kill: true },
    {
      title: "The process restarts and the call is made again",
      reply: {
        text: "test_spaces fails because parse() keeps the spaces around keys and values.",
      },
    },
  ],
  annotations: [],
};
