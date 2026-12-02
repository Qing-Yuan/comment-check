import express from "express";
import multer from "multer";
import { fileURLToPath } from "node:url";
import { check } from "./engine.js";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));

app.post(
  "/api/check",
  upload.fields([
    { name: "old", maxCount: 1 },
    { name: "new", maxCount: 1 },
  ]),
  async (req, res) => {
    const oldFile = req.files?.old?.[0];
    const newFile = req.files?.new?.[0];
    if (!oldFile || !newFile) {
      return res.status(400).json({ error: "Upload both the old (commented) and the new .docx." });
    }
    try {
      res.json(await check(oldFile.buffer, newFile.buffer));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  },
);

const port = process.env.PORT ?? 3000;
app.listen(port, () => console.log(`comment-check running at http://localhost:${port}`));
