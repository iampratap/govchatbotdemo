import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import faqRoutes from "./routes/faqRoutes";
import chatRoutes from "./routes/chatRoutes";
import formRoutes from "./routes/formRoutes";
import { finalizeFormSubmission } from "./services/formSubmissionFinalize";

const app = express();
const PORT = process.env.PORT ?? 3000;

app.use(cors());
app.use(express.json());

// Static files for demo (e.g. demo.html)
app.use(express.static(path.join(process.cwd(), "public")));

app.use("/api/faq", faqRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/forms", formRoutes);

// Form submissions: save to JSON as data/{formId}-submittion.json
app.post("/api/register", async (req, res) => {
  try {
    const payload: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.body ?? {})) {
      payload[k] = v == null ? "" : String(v);
    }
    const submission = await finalizeFormSubmission("user-registration", payload);
    res.status(201).json({
      ok: true,
      id: submission.id,
      message: "Registration received.",
      summaryPdfUrl: submission.summaryPdfUrl,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post("/api/investor-wizard", async (req, res) => {
  try {
    const raw = req.body as Record<string, unknown>;
    const chatSid = typeof raw._sessionId === "string" ? raw._sessionId : undefined;
    const payload: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k === "_sessionId") continue;
      payload[k] = v == null ? "" : String(v);
    }
    const submission = await finalizeFormSubmission("investor-wizard", payload, {
      chatSessionId: chatSid,
    });
    res.status(201).json({
      ok: true,
      id: submission.id,
      message: "Investor Wizard submission received.",
      summaryPdfUrl: submission.summaryPdfUrl,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`FAQ Chatbot API listening on http://localhost:${PORT}`);
  console.log(`Demo: http://localhost:${PORT}/demo.html`);
});
