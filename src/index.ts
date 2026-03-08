import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import faqRoutes from "./routes/faqRoutes";
import chatRoutes from "./routes/chatRoutes";

const app = express();
const PORT = process.env.PORT ?? 3000;

app.use(cors());
app.use(express.json());

// Static files for demo (e.g. demo.html)
app.use(express.static(path.join(process.cwd(), "public")));

app.use("/api/faq", faqRoutes);
app.use("/api/chat", chatRoutes);

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`FAQ Chatbot API listening on http://localhost:${PORT}`);
  console.log(`Demo: http://localhost:${PORT}/demo.html`);
});
