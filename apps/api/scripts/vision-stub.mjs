// Stand-in LiteLLM vision endpoint for the Playwright suite.
// Returns a fixed Etna Rosso extraction for any image so label scanning can be tested without
// network access or token spend.
import { createServer } from "node:http";

const port = Number(process.env.PORT || 4010);
const canned = {
  producer: "Tenuta delle Terre Nere",
  name: "Etna Rosso",
  vintage: "2023",
  color: "red",
  varietal: null,
  country: "Italy",
  region: "Sicily",
  appellation: "Etna Rosso DOC",
  confidence: 0.95,
};

createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(canned) } }] }));
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`[vision-stub] listening on http://127.0.0.1:${port}`);
});
